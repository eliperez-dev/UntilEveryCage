use axum::{
    Extension,
    extract::State,
    http::{StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::{MethodRouter, get},
};
use serde::{Deserialize, Serialize};
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;
use uec_api::ApiState;
use uuid::Uuid;

const FEATURED_TIMEOUT: Duration = Duration::from_millis(350);
const FEATURED_MARKER: &str = "<!-- uec-featured-facilities -->";

type FeatureCache = Arc<Mutex<Option<(ReleaseIdentity, Arc<str>)>>>;

#[derive(PartialEq)]
struct ReleaseIdentity {
    id: String,
    manifest: String,
    generation: i64,
}

#[derive(Deserialize)]
struct Selection {
    id: String,
    category: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Facility {
    id: String,
    category: String,
    name: String,
    city: Option<String>,
    country: Option<String>,
    precision: String,
    latitude: f64,
    longitude: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Featured<'a> {
    release_id: &'a str,
    facilities: Vec<Facility>,
}

pub(crate) fn route() -> MethodRouter<ApiState> {
    let cache: FeatureCache = Default::default();
    get(document).layer(Extension(cache))
}

async fn document(
    State(state): State<ApiState>,
    Extension(cache): Extension<FeatureCache>,
) -> Response {
    let Ok(shell) = tokio::fs::read_to_string("static/index.html").await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !shell.contains(FEATURED_MARKER) {
        return Html(shell).into_response();
    }
    let feature = tokio::time::timeout(FEATURED_TIMEOUT, featured(&state, &cache))
        .await
        .ok()
        .flatten();
    let shell = shell.replacen(FEATURED_MARKER, feature.as_deref().unwrap_or(""), 1);
    // A browser or intermediary must not reuse a document with withdrawn examples.
    ([(header::CACHE_CONTROL, "no-store")], Html(shell)).into_response()
}

async fn featured(state: &ApiState, cache: &FeatureCache) -> Option<Arc<str>> {
    let mut client = state.database.as_ref()?.get().await.ok()?;
    let transaction = client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
        .ok()?;
    let release = transaction
        .query_opt(
            r#"
        WITH current_release AS (
            SELECT release_id FROM uec.releases
            WHERE profile='official' AND status='promoted' AND test_only IS NOT TRUE
            ORDER BY created_at DESC, release_id DESC LIMIT 1
        )
        SELECT r.release_id, manifest.manifest_sha256::text, generation.generation
        FROM current_release r
        JOIN uec.public_discovery_read_models model USING (release_id)
        JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id
            AND manifest.manifest_sha256=model.manifest_sha256
        CROSS JOIN uec.public_suppression_generation generation
    "#,
            &[],
        )
        .await
        .ok()??;
    let identity = ReleaseIdentity {
        id: release.get(0),
        manifest: release.get(1),
        generation: release.get(2),
    };
    let cached = cache
        .lock()
        .await
        .as_ref()
        .filter(|(key, _)| key == &identity)
        .map(|(_, value)| Arc::clone(value));
    if let Some(value) = cached {
        transaction.commit().await.ok()?;
        return Some(value);
    }

    let selection: Vec<Selection> =
        serde_json::from_str(include_str!("landing_facilities.json")).ok()?;
    let ids: Vec<Uuid> = selection
        .iter()
        .map(|entry| Uuid::parse_str(&entry.id))
        .collect::<Result<_, _>>()
        .ok()?;
    let rows = transaction.query(r#"
        SELECT DISTINCT ON (facility_id) facility_id, canonical_name, city, country_code,
            display_precision, ST_Y(display_location::geometry), ST_X(display_location::geometry)
        FROM uec.public_discovery_api_read_model
        WHERE release_id=$1 AND facility_id=ANY($2)
          AND display_location IS NOT NULL AND display_precision IN ('exact', 'source_reported', 'approximate')
          AND NULLIF(btrim(canonical_name), '') IS NOT NULL
        ORDER BY facility_id, observation_id
    "#, &[&identity.id, &ids]).await.ok()?;
    let facilities = selection
        .into_iter()
        .zip(ids)
        .filter_map(|(entry, id)| {
            let row = rows.iter().find(|row| row.get::<_, Uuid>(0) == id)?;
            Some(Facility {
                id: entry.id,
                category: entry.category,
                name: row.get(1),
                city: row.get(2),
                country: row.get(3),
                precision: row.get(4),
                latitude: row.get(5),
                longitude: row.get(6),
            })
        })
        .collect();
    transaction.commit().await.ok()?;
    let value: Arc<str> = feature_element(&Featured {
        release_id: &identity.id,
        facilities,
    })
    .ok()?
    .into();
    *cache.lock().await = Some((identity, Arc::clone(&value)));
    Some(value)
}

fn feature_element(data: &Featured<'_>) -> serde_json::Result<String> {
    let json = serde_json::to_string(data)?.replace('<', "\\u003c");
    Ok(format!(
        r#"<script id="uec-featured-facilities" type="application/json">{json}</script>"#
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn featured_json_cannot_close_the_script_element() {
        let data = Featured {
            release_id: "</script><script>",
            facilities: vec![],
        };
        let html = feature_element(&data).unwrap();
        assert_eq!(html.matches("</script>").count(), 1);
        assert!(html.contains("\\u003c/script>"));
    }
}
