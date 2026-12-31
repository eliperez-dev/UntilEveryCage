// Until Every Cage is Empty
// Copyright (C) 2025 Eli Perez
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program. If not, see <https://www.gnu.org/licenses/>.

// Contact the developer directly at untileverycageproject@protonmail.com
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method};
use axum::{
    Json,
    http::{Response, StatusCode},
    response::IntoResponse,
};
use deadpool_postgres::Pool;
use include_dir::{Dir, include_dir};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::error::Error;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

pub mod community;
pub mod graph_private;
pub mod graph_public;
pub mod municipality_references;
mod public_search;

pub fn v2_error(
    status: StatusCode,
    code: &'static str,
    message: &'static str,
) -> Response<axum::body::Body> {
    (
        status,
        Json(json!({"api_version":"v2", "error": {"code": code, "message": message}})),
    )
        .into_response()
}

fn test_release_query_error_class(error: &tokio_postgres::Error) -> &'static str {
    match error.as_db_error().map(|database_error| database_error.code().code()) {
        Some("57014") => "statement_timeout_or_query_canceled",
        Some("53100") => "database_capacity",
        Some("53300") => "database_capacity",
        Some("55P03") => "lock_not_available",
        Some("40P01") => "deadlock",
        Some("40001") => "serialization_failure",
        Some(code) if code.starts_with("08") => "database_connection",
        Some(_) => "database_other",
        None => "client_or_protocol",
    }
}

fn log_test_release_query_error(route: &'static str, error: &tokio_postgres::Error) {
    // This private-route diagnostic intentionally records only a bounded error
    // class and SQLSTATE: never SQL, bind values, source data, or messages.
    let sqlstate = error
        .as_db_error()
        .map(|database_error| database_error.code().code());
    println!(
        "{}",
        json!({
            "event": "test_release_query_error",
            "route": route,
            "database_error_class": test_release_query_error_class(error),
            "database_sqlstate": sqlstate,
        })
    );
}

#[derive(Debug, Deserialize)]
pub struct PrivateGraphSearchParams {
    pub q: Option<String>,
    pub limit: Option<i64>,
}

/// Private evidence-only graph search. This is intentionally not a public projection.
pub async fn get_private_graph_search_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<PrivateGraphSearchParams>,
) -> impl IntoResponse {
    if !graph_private::authorized(&headers) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "private_graph_unavailable",
            "private graph unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "private_graph_unavailable",
            "private graph database unavailable",
        );
    };
    let q = params.q.unwrap_or_default().trim().to_string();
    let limit = params.limit.unwrap_or(25).clamp(1, 100);
    let client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "private_graph_unavailable",
                "private graph database unavailable",
            );
        }
    };
    let rows = match client.query("SELECT entity_type, entity_id, display_name, source_id, source_identifier, observed_at FROM (SELECT 'facility' AS entity_type, f.facility_id AS entity_id, COALESCE(f.canonical_name, '[unnamed facility]') AS display_name, sei.source_id, sei.source_identifier, sei.observed_at FROM uec.facilities f LEFT JOIN uec.source_entity_identifiers sei ON sei.facility_id=f.facility_id UNION ALL SELECT 'organization', o.organization_id, COALESCE(o.canonical_name, '[unnamed organization]'), sei.source_id, sei.source_identifier, sei.observed_at FROM uec.organizations o LEFT JOIN uec.source_entity_identifiers sei ON sei.organization_id=o.organization_id) entities WHERE ($1='' OR display_name ILIKE '%' || $1 || '%' OR source_identifier ILIKE '%' || $1 || '%') ORDER BY display_name, observed_at DESC NULLS LAST, entity_id, entity_type LIMIT $2", &[&q, &limit]).await { Ok(r) => r, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "private_graph_query_failed", "private graph search failed") };
    let data: Vec<Value> = rows.into_iter().map(|r| json!({"entity_type":r.get::<_,String>(0),"entity_id":r.get::<_,uuid::Uuid>(1),"display_name":r.get::<_,String>(2),"source_id":r.get::<_,Option<String>>(3),"source_identifier":r.get::<_,Option<String>>(4),"observed_at":r.get::<_,Option<chrono::DateTime<chrono::Utc>>>(5),"review_state":"unknown","privacy_status":"unknown","publication_status":"unknown"})).collect();
    Json(json!({"api_version":"private-graph-v1","data":data,"meta":{"scope":"private_evidence_only","bounded":true,"public_projection":false}})).into_response()
}

#[derive(Debug, Deserialize)]
pub struct PrivateGraphTraverseParams {
    pub entity_type: String,
    pub entity_id: uuid::Uuid,
    pub direction: Option<String>,
    pub depth: Option<i32>,
}

pub async fn get_private_graph_traverse_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<PrivateGraphTraverseParams>,
) -> impl IntoResponse {
    if !graph_private::authorized(&headers) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "private_graph_unavailable",
            "private graph unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "private_graph_unavailable",
            "private graph database unavailable",
        );
    };
    let depth = params.depth.unwrap_or(1).clamp(1, 2);
    let direction = params.direction.as_deref().unwrap_or("both");
    if !matches!(params.entity_type.as_str(), "organization" | "facility")
        || !matches!(direction, "in" | "out" | "both")
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_traversal",
            "entity type, direction, or depth is invalid",
        );
    }
    let client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "private_graph_unavailable",
                "private graph database unavailable",
            );
        }
    };
    let rows = match client.query("WITH RECURSIVE observations AS (SELECT relationship_observation_id, source_id, source_record_id, from_organization_id, target_facility_id, target_organization_id, relationship_type, assertion_status, unknown_reason, valid_from, valid_to, observed_at, confidence::double precision AS confidence, review_state, storage_state, privacy_status, publication_status FROM uec.organization_relationship_observations), edges AS (SELECT o.*, 'organization'::text AS from_type, o.from_organization_id AS from_id, CASE WHEN o.target_facility_id IS NOT NULL THEN 'facility'::text ELSE 'organization'::text END AS to_type, COALESCE(o.target_facility_id, o.target_organization_id) AS to_id FROM observations o), directions(step_direction) AS (SELECT 'out'::text WHERE $3 IN ('out','both') UNION ALL SELECT 'in'::text WHERE $3 IN ('in','both')), walk(node_type, node_id, hop) AS (SELECT $1::text, $2::uuid, 0 UNION SELECT CASE WHEN d.step_direction='out' THEN e.to_type ELSE e.from_type END, CASE WHEN d.step_direction='out' THEN e.to_id ELSE e.from_id END, w.hop + 1 FROM walk w JOIN directions d ON true JOIN edges e ON ((d.step_direction='out' AND e.from_type=w.node_type AND e.from_id=w.node_id) OR (d.step_direction='in' AND e.to_type=w.node_type AND e.to_id=w.node_id)) WHERE w.hop < $4), matched AS (SELECT DISTINCT e.relationship_observation_id FROM edges e JOIN walk w ON w.hop < $4 AND (($3 IN ('out','both') AND e.from_type=w.node_type AND e.from_id=w.node_id) OR ($3 IN ('in','both') AND e.to_type=w.node_type AND e.to_id=w.node_id))) SELECT o.relationship_observation_id, o.source_id, o.source_record_id, o.from_organization_id, o.target_facility_id, o.target_organization_id, o.relationship_type, o.assertion_status, o.unknown_reason, o.valid_from, o.valid_to, o.observed_at, o.confidence, o.review_state, o.storage_state, o.privacy_status, o.publication_status FROM observations o JOIN matched m USING (relationship_observation_id) ORDER BY o.observed_at DESC, o.relationship_observation_id DESC LIMIT 200", &[&params.entity_type, &params.entity_id, &direction, &depth]).await { Ok(r) => r, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "private_graph_query_failed", "private graph traversal failed") };
    let data: Vec<Value> = rows.into_iter().map(|r| json!({"relationship_observation_id":r.get::<_,uuid::Uuid>(0),"source_id":r.get::<_,String>(1),"source_record_id":r.get::<_,uuid::Uuid>(2),"from_organization_id":r.get::<_,Option<uuid::Uuid>>(3),"target_facility_id":r.get::<_,Option<uuid::Uuid>>(4),"target_organization_id":r.get::<_,Option<uuid::Uuid>>(5),"relationship_type":r.get::<_,Option<String>>(6),"assertion_status":r.get::<_,String>(7),"unknown_reason":r.get::<_,Option<String>>(8),"valid_from":r.get::<_,Option<chrono::NaiveDate>>(9),"valid_to":r.get::<_,Option<chrono::NaiveDate>>(10),"observed_at":r.get::<_,chrono::DateTime<chrono::Utc>>(11),"confidence":r.get::<_,Option<f64>>(12),"review_state":r.get::<_,String>(13),"storage_state":r.get::<_,String>(14),"privacy_status":r.get::<_,String>(15),"publication_status":r.get::<_,String>(16)})).collect();
    Json(json!({"api_version":"private-graph-v1","data":data,"meta":{"scope":"private_evidence_only","bounded":true,"depth":depth,"direction":direction,"contradictions_preserved":true,"public_projection":false}})).into_response()
}

fn canonical_json(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<_> = map.keys().collect();
            keys.sort();
            format!(
                "{{{}}}",
                keys.into_iter()
                    .map(|k| format!(
                        "{}:{}",
                        serde_json::to_string(k).unwrap(),
                        canonical_json(&map[k])
                    ))
                    .collect::<Vec<_>>()
                    .join(",")
            )
        }
        Value::Array(items) => format!(
            "[{}]",
            items
                .iter()
                .map(canonical_json)
                .collect::<Vec<_>>()
                .join(",")
        ),
        _ => value.to_string(),
    }
}

fn release_manifest_etag(manifest_sha256: &str, suppression_generation: i64) -> String {
    format!("\"{manifest_sha256}-{suppression_generation}\"")
}

fn if_none_match(headers: &HeaderMap, etag: &str) -> bool {
    headers
        .get(axum::http::header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value.split(',').any(|candidate| {
                let candidate = candidate.trim();
                candidate == "*" || candidate == etag || candidate.strip_prefix("W/") == Some(etag)
            })
        })
}

/// List release metadata only. Historical entries must have crossed promotion
/// and still have a manifest-bound public projection that can serve downloads.
pub async fn get_v2_releases_handler(
    State(state): State<ApiState>,
    Query(params): Query<ReleaseCatalogParams>,
) -> impl IntoResponse {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !["official", "secondary", "community"].contains(&profile) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_profile", "profile is unsupported");
    }
    let Some(pool) = state.database else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_not_configured", "V2 database is not configured");
    };
    let Ok(client) = pool.get().await else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_pool_unavailable", "database pool unavailable");
    };
    let result = client.query(r#"
        SELECT r.release_id, r.created_at
        FROM uec.releases r
        JOIN uec.public_discovery_read_models model ON model.release_id = r.release_id
        JOIN uec.release_manifests manifest
          ON manifest.release_id = r.release_id AND manifest.manifest_sha256 = model.manifest_sha256
        WHERE r.test_only IS NOT TRUE AND r.profile = $1
          AND (r.status = 'promoted' OR (r.status = 'validated' AND EXISTS (
            SELECT 1 FROM uec.public_release_history history
            WHERE history.release_id = r.release_id AND history.profile = r.profile
          )))
        ORDER BY (r.status = 'promoted') DESC, r.created_at DESC, r.release_id DESC
    "#, &[&profile]).await;
    let Ok(rows) = result else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_catalog_unavailable", "public release list unavailable");
    };
    let data = rows.iter().map(|row| {
        json!({"release_id": row.get::<_, String>(0), "created_at": row.get::<_, chrono::DateTime<chrono::Utc>>(1)})
    }).collect::<Vec<_>>();
    ([(axum::http::header::CACHE_CONTROL, "no-store")], Json(json!({"api_version": "v2", "data": data, "meta": {"profile": profile}}))).into_response()
}

pub async fn get_v2_release_manifest_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<ProfileParams>,
) -> impl IntoResponse {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !["official", "secondary", "community"].contains(&profile) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "V2 database is not configured",
        );
    };
    let client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let row = match client.query_opt("SELECT r.release_id, r.profile, m.manifest::text, m.manifest_sha256 FROM uec.releases r JOIN uec.release_manifests m ON m.release_id=r.release_id LEFT JOIN uec.public_release_history history ON history.release_id=r.release_id AND history.profile=r.profile WHERE r.test_only IS NOT TRUE AND r.profile=$1 AND ($2::text IS NULL OR r.release_id=$2) AND (r.status='promoted' OR ($2::text IS NOT NULL AND history.release_id IS NOT NULL AND r.status='validated')) ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1", &[&profile, &params.release_id]).await {
        Ok(row) => row, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_unavailable", "release manifest unavailable")
    };
    let Some(row) = row else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "release_not_found",
            "no promoted eligible release",
        );
    };
    let manifest_text: String = row.get(2);
    let manifest: Value = match serde_json::from_str(&manifest_text) {
        Ok(value) => value,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "release_manifest_invalid",
                "release manifest integrity check failed",
            );
        }
    };
    let digest: String = row.get(3);
    let actual = format!("{:x}", Sha256::digest(canonical_json(&manifest).as_bytes()));
    if actual != digest {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "release_manifest_invalid",
            "release manifest integrity check failed",
        );
    }
    let suppression_generation: i64 = match client.query_one(
        "SELECT generation FROM uec.public_suppression_generation",
        &[],
    ).await {
        Ok(row) => row.get(0),
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "suppression_generation_unavailable", "current publication eligibility unavailable"),
    };
    let etag = release_manifest_etag(&digest, suppression_generation);
    let cache_control = HeaderValue::from_static("public, max-age=0, must-revalidate");
    if if_none_match(&headers, &etag) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(axum::http::header::ETAG, etag)
            .header(axum::http::header::CACHE_CONTROL, cache_control)
            .header("x-uec-suppression-generation", suppression_generation.to_string())
            .body(axum::body::Body::empty())
            .expect("manifest 304 response is valid")
            .into_response();
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::ETAG, etag)
        .header(axum::http::header::CACHE_CONTROL, cache_control)
        .header("x-uec-suppression-generation", suppression_generation.to_string())
        .header("content-type", "application/json")
        .body(axum::body::Body::from(Json(json!({"api_version":"v2", "data": {"release_id": row.get::<_,String>(0), "profile": row.get::<_,String>(1), "manifest": manifest, "manifest_sha256": digest, "suppression_generation": suppression_generation}})).to_string()))
        .expect("manifest response is valid")
        .into_response()
}

#[derive(Debug, Deserialize)]
pub struct PublicMapFeedParams {
    pub profile: Option<String>,
    pub release_id: Option<String>,
    /// Additive compact wire format. Omitted requests retain GeoJSON compatibility.
    pub format: Option<String>,
}

const PUBLIC_MAP_FEED_MAX_FEATURES: i64 = 150_000;
const PUBLIC_MAP_FEED_CACHE_MAX_ENTRIES: usize = 8;
const PUBLIC_MAP_FEED_CACHE_MAX_BYTES: usize = 96 * 1024 * 1024;
// Increment whenever the private candidate map projection changes while its
// immutable candidate snapshot may remain the same. This keeps both the
// in-process cache and browser validators from reusing an older projection.
const PRIVATE_CANDIDATE_MAP_PROJECTION_VERSION: &str = "v4";

#[derive(Clone)]
struct PublicMapFeedCacheEntry { body: axum::body::Bytes, content_type: &'static str, last_used: u64 }
#[derive(Default)]
struct PublicMapFeedCache { entries: HashMap<String, PublicMapFeedCacheEntry>, clock: u64 }
impl PublicMapFeedCache {
    fn put(&mut self, key: String, body: axum::body::Bytes, content_type: &'static str, byte_limit: usize) -> PublicMapFeedCacheEntry {
        self.clock = self.clock.wrapping_add(1);
        let entry = PublicMapFeedCacheEntry { body, content_type, last_used: self.clock };
        // Oversized responses may be served but must not expand retained cache memory.
        self.entries.remove(&key);
        if entry.body.len() <= byte_limit {
            self.entries.insert(key, entry.clone());
            while self.entries.len() > PUBLIC_MAP_FEED_CACHE_MAX_ENTRIES
                || self.entries.values().map(|value| value.body.len()).sum::<usize>() > byte_limit {
                if let Some(oldest) = self.entries.iter().min_by_key(|(_, value)| value.last_used).map(|(key, _)| key.clone()) {
                    self.entries.remove(&oldest);
                } else { break; }
            }
        }
        entry
    }
}
static PUBLIC_MAP_FEED_CACHE: Lazy<StdMutex<PublicMapFeedCache>> = Lazy::new(|| StdMutex::new(PublicMapFeedCache::default()));
/// Coalesce concurrent cold projections. The cache is only consulted after a
/// live release/manifest/suppression identity check; it is never TTL-authoritative.
static PUBLIC_MAP_FEED_BUILD_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

fn public_map_feed_cache_get(key: &str) -> Option<PublicMapFeedCacheEntry> {
    let mut cache = PUBLIC_MAP_FEED_CACHE.lock().expect("public map feed cache lock is not poisoned");
    cache.clock = cache.clock.wrapping_add(1);
    let clock = cache.clock;
    cache.entries.get_mut(key).map(|entry| { entry.last_used = clock; entry.clone() })
}
fn public_map_feed_cache_put(key: String, body: impl Into<axum::body::Bytes>, content_type: &'static str) -> PublicMapFeedCacheEntry {
    let mut cache = PUBLIC_MAP_FEED_CACHE.lock().expect("public map feed cache lock is not poisoned");
    cache.put(key, body.into(), content_type, PUBLIC_MAP_FEED_CACHE_MAX_BYTES)
}
fn public_map_feed_response(headers: &HeaderMap, entry: PublicMapFeedCacheEntry, release_id: &str, profile: &str, manifest_sha256: &str, suppression_generation: i64) -> Response<axum::body::Body> {
    let etag = release_manifest_etag(manifest_sha256, suppression_generation);
    let cache_control = HeaderValue::from_static("public, max-age=0, must-revalidate");
    let mut builder = Response::builder().header(axum::http::header::ETAG, etag).header(axum::http::header::CACHE_CONTROL, cache_control).header("x-uec-release-id", release_id).header("x-uec-profile", profile).header("x-uec-manifest-sha256", manifest_sha256).header("x-uec-suppression-generation", suppression_generation.to_string());
    if if_none_match(headers, &release_manifest_etag(manifest_sha256, suppression_generation)) { builder = builder.status(StatusCode::NOT_MODIFIED); return builder.body(axum::body::Body::empty()).expect("map feed 304 response is valid"); }
    builder.status(StatusCode::OK).header(axum::http::header::CONTENT_TYPE, entry.content_type).body(axum::body::Body::from(entry.body)).expect("map feed response is valid")
}

fn private_candidate_map_feed_response(
    entry: PublicMapFeedCacheEntry,
    etag: &str,
) -> Response<axum::body::Body> {
    Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::ETAG, etag)
        .header(axum::http::header::CACHE_CONTROL, "private, max-age=0, must-revalidate")
        .header(axum::http::header::CONTENT_TYPE, entry.content_type)
        .body(axum::body::Body::from(entry.body))
        .expect("private candidate map feed response is valid")
}

fn private_candidate_map_identity(release_id: &str, snapshot_id: &str) -> (String, String) {
    (
        format!("\"candidate-map-{}-{snapshot_id}\"", PRIVATE_CANDIDATE_MAP_PROJECTION_VERSION),
        format!("dev-test-candidate-map-{}|{release_id}|{snapshot_id}", PRIVATE_CANDIDATE_MAP_PROJECTION_VERSION),
    )
}

/// Serialize one feature at a time instead of retaining a second JSON tree for
/// the entire feed. The completed UTF-8 buffer is shared by cache and responses.
struct MapFeedSequence<I>(I);
impl<I> Serialize for MapFeedSequence<I>
where I: Iterator + Clone, I::Item: Serialize {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeSeq;
        let mut sequence = serializer.serialize_seq(None)?;
        for feature in self.0.clone() { sequence.serialize_element(&feature)?; }
        sequence.end()
    }
}
#[derive(Serialize)]
#[serde(bound(serialize = "MapFeedSequence<I>: Serialize"))]
struct GeoJsonMapFeed<I> {
    features: MapFeedSequence<I>,
    #[serde(rename = "type")]
    kind: &'static str,
}
#[derive(Serialize)]
#[serde(bound(serialize = "MapFeedSequence<I>: Serialize"))]
struct CompactMapFeed<I> {
    dictionaries: Value,
    features: MapFeedSequence<I>,
    format: &'static str,
}
#[derive(Serialize)]
struct MapFeedEnvelope<'a, T> { api_version: &'static str, data: T, meta: &'a Value }
fn encode_map_feed<T: Serialize>(data: T, meta: &Value) -> Result<Vec<u8>, serde_json::Error> {
    serde_json::to_vec(&MapFeedEnvelope { api_version: "v2", data, meta })
}

/// Return the small, public, release-pinned point projection used by the
/// native GeoJSON map. It reads the same live-gated view as the V2 API and
/// never exposes names, addresses, or source payloads.
pub async fn get_v2_public_map_feed_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<PublicMapFeedParams>,
) -> Response<axum::body::Body> {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !V2_PROFILES.contains(&profile) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_profile", "profile is unsupported");
    }
    let Some(release_id) = params.release_id.as_deref() else {
        return v2_error(StatusCode::BAD_REQUEST, "release_id_required", "release_id is required");
    };
    if !valid_public_release_id(release_id) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_release_id", "release_id is invalid");
    }
    let compact = match params.format.as_deref() {
        None | Some("geojson") => false,
        Some("compact") => true,
        _ => return v2_error(StatusCode::BAD_REQUEST, "invalid_format", "format is unsupported"),
    };
    let Some(pool) = state.database else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_not_configured", "V2 database is not configured");
    };
    let mut client = match pool.get().await {
        Ok(client) => client,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_pool_unavailable", "database pool unavailable"),
    };
    let transaction = match client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    {
        Ok(transaction) => transaction,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_unavailable", "V2 database transaction unavailable"),
    };
    if transaction.batch_execute("SET LOCAL jit = off").await.is_err() {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_unavailable", "V2 database transaction unavailable");
    }
    let release = match transaction.query_opt(
        "SELECT manifest.manifest::text, manifest.manifest_sha256, model.manifest_sha256, COALESCE(release.summary->>'candidate_only'='true',false) FROM uec.releases release JOIN uec.public_discovery_read_models model ON model.release_id=release.release_id JOIN uec.release_manifests manifest ON manifest.release_id=release.release_id AND manifest.manifest_sha256=model.manifest_sha256 LEFT JOIN uec.public_release_history history ON history.release_id=release.release_id AND history.profile=release.profile WHERE release.release_id=$1 AND release.profile=$2 AND (release.status='promoted' OR (history.release_id IS NOT NULL AND release.status='validated')) AND release.test_only IS NOT TRUE",
        &[&release_id, &profile],
    ).await {
        Ok(row) => row,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_feed_unavailable", "public map feed unavailable"),
    };
    let Some(release) = release else {
        return v2_error(StatusCode::GONE, "release_unavailable", "displayed release is no longer eligible");
    };
    let manifest_text: String = release.get(0);
    let manifest: Value = match serde_json::from_str(&manifest_text) {
        Ok(manifest) => manifest,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed"),
    };
    let manifest_sha256: String = release.get(1);
    let model_sha256: String = release.get(2);
    let public_read_model = if release.get::<_, bool>(3) {
        "uec.public_discovery_api_candidate_read_model"
    } else {
        "uec.public_discovery_api_read_model"
    };
    if manifest_sha256 != model_sha256
        || format!("{:x}", Sha256::digest(canonical_json(&manifest).as_bytes())) != manifest_sha256
    {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed");
    }
    let suppression_generation: i64 = match transaction.query_one(
        "SELECT generation FROM uec.public_suppression_generation",
        &[],
    ).await {
        Ok(row) => row.get(0),
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "suppression_generation_unavailable", "current publication eligibility unavailable"),
    };
    let cache_key = format!("v1|{}|{}|{}|{}|{}", profile, release_id, manifest_sha256, suppression_generation, if compact { "compact" } else { "geojson" });
    if let Some(entry) = public_map_feed_cache_get(&cache_key) {
        if transaction.commit().await.is_err() { return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed"); }
        return public_map_feed_response(&headers, entry, release_id, profile, &manifest_sha256, suppression_generation);
    }
    // One request constructs a given public identity. Waiters still performed
    // the live check above, then reuse the exact identity-keyed bytes.
    let _build_guard = PUBLIC_MAP_FEED_BUILD_LOCK.lock().await;
    if let Some(entry) = public_map_feed_cache_get(&cache_key) {
        if transaction.commit().await.is_err() { return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed"); }
        return public_map_feed_response(&headers, entry, release_id, profile, &manifest_sha256, suppression_generation);
    }
    let rows = match transaction.query(
        &format!(r#"
        WITH current_facilities AS MATERIALIZED (
          SELECT DISTINCT ON (facility_id)
                 facility_id, observation_id, display_location, display_precision,
                 provenance_source_id, country_code
          FROM {public_read_model}
          WHERE release_id=$1
          ORDER BY facility_id,
                   (display_location IS NOT NULL AND display_precision <> 'unmapped') DESC,
                   observation_id
        ), counts AS (
          SELECT count(*)::bigint AS public_record_count,
                 count(*) FILTER (WHERE display_location IS NOT NULL AND display_precision <> 'unmapped')::bigint AS feature_count
          FROM current_facilities
        ), taxonomy AS MATERIALIZED (
          SELECT current.observation_id, min(s.display_category) AS display_category,
                 array_agg(DISTINCT a.primary_key ORDER BY a.primary_key)
                   FILTER (WHERE a.primary_key IS NOT NULL) AS primary_categories
          FROM current_facilities current
          JOIN uec.observation_taxonomy_assignment_sets s
            ON s.observation_id=current.observation_id
           AND s.taxonomy_version='uec-taxonomy-v1'
           AND NOT EXISTS (
             SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
             WHERE newer.observation_id=s.observation_id
               AND newer.taxonomy_version=s.taxonomy_version
               AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id)
           )
          LEFT JOIN uec.observation_taxonomy_assignments a
            ON a.assignment_set_id=s.assignment_set_id
          GROUP BY current.observation_id
        ), feed AS (
          SELECT current.facility_id, ST_X(current.display_location::geometry) AS longitude,
                 ST_Y(current.display_location::geometry) AS latitude, current.display_precision AS precision,
                 current.provenance_source_id AS source_id,
                 COALESCE(taxonomy.display_category, 'unclassified') AS category_key,
                 COALESCE(taxonomy.primary_categories, ARRAY['unclassified']::text[]) AS category_keys,
                 current.country_code
          FROM current_facilities current
          LEFT JOIN taxonomy ON taxonomy.observation_id=current.observation_id
          WHERE current.display_location IS NOT NULL AND current.display_precision <> 'unmapped'
        ), bounded_feed AS (
          SELECT * FROM feed ORDER BY facility_id LIMIT $2
        )
        SELECT counts.public_record_count, counts.feature_count,
               bounded_feed.facility_id, bounded_feed.longitude, bounded_feed.latitude,
               bounded_feed.precision, bounded_feed.source_id, bounded_feed.category_key,
               bounded_feed.category_keys, bounded_feed.country_code
        FROM counts LEFT JOIN bounded_feed ON TRUE
        ORDER BY bounded_feed.facility_id
        "#),
        &[&release_id, &(PUBLIC_MAP_FEED_MAX_FEATURES + 1)],
    ).await {
        Ok(rows) => rows,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_feed_unavailable", "public map feed unavailable"),
    };
    let Some(first_row) = rows.first() else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_feed_unavailable", "public map feed is inconsistent with its release counts");
    };
    let public_record_count: i64 = first_row.get(0);
    let feature_count: i64 = first_row.get(1);
    if feature_count > PUBLIC_MAP_FEED_MAX_FEATURES {
        return v2_error(StatusCode::PAYLOAD_TOO_LARGE, "map_feed_too_large", "public map feed exceeds its feature limit");
    }
    if rows.iter().filter(|row| row.get::<_, Option<uuid::Uuid>>(2).is_some()).count() as i64 != feature_count {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_feed_unavailable", "public map feed is inconsistent with its release counts");
    }
    if transaction.commit().await.is_err() {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed");
    }
    let etag = release_manifest_etag(&manifest_sha256, suppression_generation);
    let cache_control = HeaderValue::from_static("public, max-age=0, must-revalidate");
    let unmapped_count = public_record_count - feature_count;
    if if_none_match(&headers, &etag) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(axum::http::header::ETAG, etag)
            .header(axum::http::header::CACHE_CONTROL, cache_control)
            .header("x-uec-release-id", release_id)
            .header("x-uec-profile", profile)
            .header("x-uec-suppression-generation", suppression_generation.to_string())
            .body(axum::body::Body::empty())
            .expect("map feed 304 response is valid");
    }
    let meta = json!({
        "profile": profile, "release_id": release_id,
        "manifest_sha256": manifest_sha256, "suppression_generation": suppression_generation,
        "dataset_version": manifest.get("dataset_version").and_then(Value::as_str),
        "release_label": manifest.get("release_label").and_then(Value::as_str),
        "public_record_count": public_record_count, "feature_count": feature_count,
        "unmapped_count": unmapped_count
    });
    let encoded = if compact {
        let mut source_ids = Vec::<String>::new();
        let mut category_keys = Vec::<String>::new();
        let mut precisions = Vec::<String>::new();
        let mut source_index = HashMap::<String, usize>::new();
        let mut category_index = HashMap::<String, usize>::new();
        let mut precision_index = HashMap::<String, usize>::new();
        let intern = |value: String, values: &mut Vec<String>, indexes: &mut HashMap<String, usize>| {
            if let Some(index) = indexes.get(&value) { *index } else {
                let index = values.len(); values.push(value.clone()); indexes.insert(value, index); index
            }
        };
        for row in rows.iter().filter(|row| row.get::<_, Option<uuid::Uuid>>(2).is_some()) {
            intern(row.get::<_, String>(6), &mut source_ids, &mut source_index);
            intern(row.get::<_, String>(7), &mut category_keys, &mut category_index);
            intern(row.get::<_, String>(5), &mut precisions, &mut precision_index);
            for value in row.get::<_, Vec<String>>(8) { intern(value, &mut category_keys, &mut category_index); }
        }
        let features = rows.iter().filter_map(|row| {
            let facility_id = row.get::<_, Option<uuid::Uuid>>(2)?;
            let source = source_index[&row.get::<_, String>(6)];
            let category = category_index[&row.get::<_, String>(7)];
            let precision = precision_index[&row.get::<_, String>(5)];
            let categories = row.get::<_, Vec<String>>(8).into_iter().map(|value| category_index[&value]).collect::<Vec<_>>();
            Some(json!([facility_id, row.get::<_, f64>(3), row.get::<_, f64>(4), source, category, categories, precision, row.get::<_, String>(9)]))
        });
        encode_map_feed(CompactMapFeed {
            dictionaries: json!({"source_ids": source_ids, "category_keys": category_keys, "precisions": precisions}),
            features: MapFeedSequence(features), format: "compact-v1",
        }, &meta)
    } else {
        let features = rows.iter().filter_map(|row| {
            let facility_id: uuid::Uuid = row.get::<_, Option<uuid::Uuid>>(2)?;
            let category_key: String = row.get(7);
            Some(json!({
                "type": "Feature",
                "id": facility_id,
                "geometry": {"type": "Point", "coordinates": [row.get::<_, f64>(3), row.get::<_, f64>(4)]},
                "properties": {
                    "facility_id": facility_id,
                    "source_id": row.get::<_, String>(6),
                    "country_code": row.get::<_, String>(9),
                    "category_key": category_key,
                    "category_keys": row.get::<_, Vec<String>>(8),
                    "precision": row.get::<_, String>(5),
                    "weight": 1
                }
            }))
        });
        encode_map_feed(GeoJsonMapFeed { features: MapFeedSequence(features), kind: "FeatureCollection" }, &meta)
    };
    let body = match encoded {
        Ok(body) => body,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_feed_unavailable", "public map feed could not be encoded"),
    };
    drop(rows);
    let content_type = if compact { "application/json" } else { "application/geo+json" };
    let entry = public_map_feed_cache_put(cache_key, body, content_type);
    public_map_feed_response(&headers, entry, release_id, profile, &manifest_sha256, suppression_generation)
}

fn valid_public_release_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 160
        && value != "."
        && value != ".."
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

#[derive(Deserialize)]
pub struct PublicMapTilePath {
    release_id: String,
    tile_path: String,
}

#[derive(Deserialize)]
pub struct PublicMapTileParams {
    profile: Option<String>,
}

/// Serve an immutable MVT only while its release/profile and suppression
/// generation remain currently eligible. The staged artifact directory is
/// private until promotion makes the manifest lookup succeed.
fn map_artifact_feature_schema_valid(map_artifact: &Value) -> bool {
    let v1_properties = json!(["feature_key", "kind", "count", "exact_count", "coarse_count", "next_zoom", "record_id", "category_key"]);
    let v2_properties = json!(["feature_key", "kind", "count", "exact_count", "coarse_count", "next_zoom", "record_id", "category_key", "category_keys_compact"]);
    (map_artifact["feature_schema_version"] == "uec-map-feature-v1" && map_artifact["feature_properties"] == v1_properties)
        || (map_artifact["feature_schema_version"] == "uec-map-feature-v2" && map_artifact["feature_properties"] == v2_properties)
}

pub async fn get_v2_map_tile_handler(
    State(state): State<ApiState>,
    Path(path): Path<PublicMapTilePath>,
    headers: HeaderMap,
    Query(params): Query<PublicMapTileParams>,
) -> impl IntoResponse {
    if path.release_id.is_empty()
        || path.release_id.len() > 160
        || !path.release_id.bytes().all(|value| value.is_ascii_alphanumeric() || matches!(value, b'.' | b'_' | b'-'))
        || path.release_id == "."
        || path.release_id == ".."
    {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_map_tile", "tile coordinates or release ID are invalid");
    }
    let profile = params.profile.as_deref().unwrap_or("official");
    if !V2_PROFILES.contains(&profile) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_profile", "profile is unsupported");
    }
    let parts = path.tile_path.split('/').collect::<Vec<_>>();
    if parts.len() != 3 {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_map_tile", "tile coordinates are invalid");
    }
    let (Ok(z), Ok(x), Ok(y)) = (parts[0].parse::<u8>(), parts[1].parse::<u32>(), parts[2].strip_suffix(".mvt").unwrap_or("").parse::<u32>()) else {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_map_tile", "tile coordinates are invalid");
    };
    if z > 14 || x >= (1u32 << z) || y >= (1u32 << z) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_map_tile", "tile coordinates are invalid");
    }
    let Some(pool) = state.database else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_not_configured", "V2 database is not configured");
    };
    let client = match pool.get().await {
        Ok(client) => client,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_pool_unavailable", "database pool unavailable"),
    };
    let release_row = match client.query_opt(
        "SELECT manifest.manifest::text,manifest.manifest_sha256 FROM uec.releases release JOIN uec.release_manifests manifest ON manifest.release_id=release.release_id LEFT JOIN uec.public_release_history history ON history.release_id=release.release_id AND history.profile=release.profile WHERE release.release_id=$1 AND release.profile=$2 AND (release.status='promoted' OR (history.release_id IS NOT NULL AND release.status='validated')) AND release.test_only IS NOT TRUE",
        &[&path.release_id, &profile],
    ).await {
        Ok(row) => row,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_tile_unavailable", "public map tile unavailable"),
    };
    let Some(release_row) = release_row else {
        return v2_error(StatusCode::GONE, "release_unavailable", "displayed release is no longer eligible");
    };
    let manifest_text: String = release_row.get(0);
    let manifest: Value = match serde_json::from_str(&manifest_text) {
        Ok(manifest) => manifest,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed"),
    };
    let manifest_digest: String = release_row.get(1);
    if format!("{:x}", Sha256::digest(canonical_json(&manifest).as_bytes())) != manifest_digest {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed");
    }
    let map_artifact = &manifest["map_artifact"];
    let expected_template = format!("/api/v2/releases/{}/map/tiles/{{z}}/{{x}}/{{y}}.mvt?profile={}", path.release_id, profile);
    if map_artifact["release_id"] != path.release_id
        || map_artifact["profile"] != profile
        || map_artifact["source_layer"] != "uec_map"
        || !map_artifact_feature_schema_valid(map_artifact)
        || map_artifact["min_zoom"].as_u64() != Some(0)
        || map_artifact["max_zoom"].as_u64() != Some(14)
        || map_artifact["tile_url_template"] != expected_template
        || map_artifact["cache_policy"]["max_age_seconds"].as_u64() != Some(0)
        || map_artifact["cache_policy"]["cache_control"] != "public, max-age=0, must-revalidate"
    {
        return v2_error(StatusCode::NOT_FOUND, "map_artifact_not_found", "public map tile unavailable");
    }
    let suppression_generation: i64 = match client.query_one("SELECT generation FROM uec.public_suppression_generation", &[]).await {
        Ok(row) => row.get(0),
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "suppression_generation_unavailable", "current publication eligibility unavailable"),
    };
    if map_artifact["suppression_generation"].as_i64() != Some(suppression_generation) {
        return v2_error(StatusCode::GONE, "map_artifact_revoked", "map artifact is no longer eligible");
    }
    let Some(tile) = map_artifact["tiles"].as_array().and_then(|tiles| tiles.iter().find(|tile| {
        tile["z"].as_u64() == Some(u64::from(z))
            && tile["x"].as_u64() == Some(u64::from(x))
            && tile["y"].as_u64() == Some(u64::from(y))
    })) else {
        return v2_error(StatusCode::NOT_FOUND, "map_tile_not_found", "map tile contains no public features");
    };
    let Some(root) = std::env::var_os("UEC_PUBLIC_MAP_ARTIFACT_ROOT").map(PathBuf::from) else {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_artifact_unavailable", "public map artifacts are not configured");
    };
    let tile_path = root.join(&path.release_id).join(profile).join(z.to_string()).join(x.to_string()).join(format!("{y}.mvt"));
    let bytes = match std::fs::read(&tile_path) {
        Ok(bytes) if bytes.len() <= 2 * 1024 * 1024 => bytes,
        _ => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_artifact_unavailable", "public map artifact is unavailable"),
    };
    let expected_digest = tile["sha256"].as_str().unwrap_or_default();
    let actual_digest = format!("{:x}", Sha256::digest(&bytes));
    if expected_digest.len() != 64 || actual_digest != expected_digest {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "map_artifact_invalid", "public map artifact integrity check failed");
    }
    let etag = format!("\"{expected_digest}\"");
    let max_age = map_artifact["cache_policy"]["max_age_seconds"].as_u64().unwrap_or(0).min(30);
    let cache_control = format!("public, max-age={max_age}, must-revalidate");
    if if_none_match(&headers, &etag) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(axum::http::header::ETAG, etag)
            .header(axum::http::header::CACHE_CONTROL, cache_control)
            .header("x-uec-release-id", path.release_id)
            .header("x-uec-profile", profile)
            .header("x-uec-suppression-generation", suppression_generation.to_string())
            .body(axum::body::Body::empty())
            .expect("map tile 304 response is valid")
            .into_response();
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, "application/vnd.mapbox-vector-tile")
        .header(axum::http::header::ETAG, etag)
        .header(axum::http::header::CACHE_CONTROL, cache_control)
        .header("x-uec-release-id", path.release_id)
        .header("x-uec-profile", profile)
        .header("x-uec-suppression-generation", suppression_generation.to_string())
        .body(axum::body::Body::from(bytes))
        .expect("map tile response is valid")
        .into_response()
}

#[derive(Serialize)]
struct V2ExportRow {
    facility_id: uuid::Uuid,
    canonical_name: Option<String>,
    country_code: String,
    city: Option<String>,
    category: String,
    display_precision: String,
    geometry_provenance: String,
    factual_review_status: String,
    privacy_screening_status: String,
    project_approval: String,
    reviewer_role: Option<String>,
    source_type: String,
    provenance_source_id: String,
    provenance_source_name: String,
    provenance_source_url: String,
    provenance_retrieved_at: chrono::DateTime<chrono::Utc>,
    source_rights_status: String,
    release_id: String,
    release_profile: String,
    profile_notice: String,
    publication_warning: Option<String>,
    manifest_sha256: String,
}

const UNREVIEWED_COMMUNITY_WARNING: &str =
    "Unreviewed community claim — not verified by Until Every Cage";
const COMMUNITY_EXPORT_NOTICE: &str = "Opt-in community profile: privacy-screened claims may be factually unreviewed and are not necessarily project-approved.";

fn export_profile_notice(profile: &str) -> &'static str {
    if profile == "community" {
        COMMUNITY_EXPORT_NOTICE
    } else {
        "Curated release profile: rows require project approval and privacy screening."
    }
}

fn export_publication_warning(profile: &str, factual_review_status: &str) -> Option<String> {
    (profile == "community" && factual_review_status == "unreviewed")
        .then(|| UNREVIEWED_COMMUNITY_WARNING.to_string())
}

fn csv_safe_option(value: Option<String>) -> Option<String> {
    value.map(csv_safe_value)
}

pub async fn get_v2_locations_export_handler(
    State(state): State<ApiState>,
    Query(params): Query<V2ExportParams>,
    method: Method,
) -> impl IntoResponse {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !["official", "secondary", "community"].contains(&profile) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    if params.country_code.as_deref().is_some_and(|code| code.len() != 2 || !code.bytes().all(|byte| byte.is_ascii_uppercase())) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_country_code", "country_code must be a two-letter uppercase code");
    }
    if params.source_id.as_deref().is_some_and(|id| !valid_public_release_id(id)) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_source_id", "source_id is invalid");
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "V2 database is not configured",
        );
    };
    let mut client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let transaction = match client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    {
        Ok(transaction) => transaction,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_transaction_unavailable",
                "V2 database transaction unavailable",
            );
        }
    };
    if transaction.batch_execute("SET LOCAL jit = off").await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_unavailable",
            "V2 database transaction unavailable",
        );
    }
    let release = match transaction.query_opt("SELECT r.release_id, m.manifest_sha256, (model.release_id IS NOT NULL AND manifest.release_id IS NOT NULL), COALESCE(r.summary->>'candidate_only'='true',false) FROM uec.releases r LEFT JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id LEFT JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 LEFT JOIN uec.release_manifests m ON m.release_id=r.release_id LEFT JOIN uec.public_release_history history ON history.release_id=r.release_id AND history.profile=r.profile WHERE r.test_only IS NOT TRUE AND r.profile=$1 AND ($2::text IS NULL OR r.release_id=$2) AND (r.status='promoted' OR ($2::text IS NOT NULL AND history.release_id IS NOT NULL AND r.status='validated')) ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1", &[&profile, &params.release_id]).await {
        Ok(row) => row, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_query_failed", "release query failed")
    };
    let Some(release) = release else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "release_not_found",
            "no promoted eligible release",
        );
    };
    let release_id: String = release.get(0);
    let manifest_sha256: String = release.get(1);
    if !release.get::<_, bool>(2) {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "read_model_unavailable",
            "public discovery read model is missing or stale",
        );
    }
    let public_read_model = if release.get::<_, bool>(3) {
        "uec.public_discovery_api_candidate_read_model"
    } else {
        "uec.public_discovery_api_read_model"
    };
    if method == Method::HEAD && params.availability == Some(true) {
        // The public view partitions by facility. Narrow by those partition
        // keys first, then check the same live export eligibility for that
        // country and source without computing counts or generating a CSV.
        let result = transaction.query_one(
            &format!(r#"
                SELECT EXISTS (
                    SELECT 1
                    FROM uec.public_discovery_read_model_rows candidate
                    CROSS JOIN LATERAL (
                        SELECT 1
                        FROM {public_read_model} h
                        WHERE h.release_id = candidate.release_id
                          AND h.facility_id = candidate.facility_id
                          AND h.country_code = candidate.country_code
                          AND h.provenance_source_id = candidate.provenance_source_id
                        LIMIT 1
                    ) eligible
                    WHERE candidate.release_id = $1
                      AND ($2::text IS NULL OR candidate.country_code = $2)
                      AND ($3::text IS NULL OR candidate.provenance_source_id = $3)
                )
            "#),
            &[&release_id, &params.country_code, &params.source_id],
        ).await;
        let has_rows = match result {
            Ok(row) => row.get::<_, bool>(0),
            Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "export_query_failed", "public export unavailable"),
        };
        if transaction.commit().await.is_err() {
            return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed");
        }
        return Response::builder()
            .status(StatusCode::OK)
            .header("cache-control", "no-store")
            .header("x-uec-release-id", release_id)
            .header("x-uec-export-profile", profile)
            .header("x-uec-export-has-rows", if has_rows { "true" } else { "false" })
            .body(axum::body::Body::empty())
            .unwrap()
            .into_response();
    }
    let requested_limit = match params.limit.as_deref().map(str::parse::<i64>).transpose() {
        Ok(Some(value)) if (1..=1000).contains(&value) => Some(value),
        Ok(None) => None,
        _ => return v2_error(StatusCode::BAD_REQUEST, "invalid_limit", "limit must be between 1 and 1000"),
    };
    let scope = "h.release_id = $1 AND ($2::text IS NULL OR h.country_code = $2) AND ($3::text IS NULL OR h.provenance_source_id = $3)";
    let params_for_scope: &[&(dyn tokio_postgres::types::ToSql + Sync)] =
        &[&release_id, &params.country_code, &params.source_id];
    let bounded_count = if requested_limit.is_some() {
        match transaction.query_one(
            &format!("SELECT count(DISTINCT h.facility_id)::bigint FROM {public_read_model} h WHERE {scope}"),
            params_for_scope,
        ).await {
            Ok(row) => Some(row.get::<_, i64>(0)),
            Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "export_query_failed", "public export unavailable"),
        }
    } else {
        None
    };
    let rows = match transaction.query(&format!(r#"
        SELECT h.facility_id, h.canonical_name, h.country_code, h.city, h.classification_category,
               h.display_precision, h.factual_review_status, h.privacy_screening_status, h.maintainer_approval,
               h.reviewer_role, h.provenance_origin_type, h.provenance_source_id, h.provenance_source_name,
               h.provenance_source_url, h.provenance_retrieved_at, h.source_rights_status, h.release_id,
               h.geometry_provenance::text
        FROM {public_read_model} h WHERE {scope} ORDER BY h.facility_id LIMIT $4
    "#), &[&release_id, &params.country_code, &params.source_id, &requested_limit.map(|limit| limit + 1)]).await {
        Ok(rows) => rows, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "export_query_failed", "public export unavailable")
    };
    let total_count = bounded_count.unwrap_or_else(|| {
        // Unbounded exports already read the entire set in facility order.
        rows.chunk_by(|left, right| left.get::<_, uuid::Uuid>(0) == right.get::<_, uuid::Uuid>(0)).count() as i64
    });
    let fetched_count = rows.len();
    let truncated = requested_limit.is_some_and(|limit| fetched_count as i64 > limit);
    let returned_count = requested_limit.map_or(fetched_count, |limit| fetched_count.min(limit as usize));
    let mut writer = csv::Writer::from_writer(Vec::new());
    if rows.is_empty() && (params.country_code.is_some() || params.source_id.is_some())
        && writer.write_record([
            "facility_id", "canonical_name", "country_code", "city", "category", "display_precision",
            "geometry_provenance", "factual_review_status", "privacy_screening_status", "project_approval",
            "reviewer_role", "source_type", "provenance_source_id", "provenance_source_name", "provenance_source_url",
            "provenance_retrieved_at", "source_rights_status", "release_id", "release_profile", "profile_notice",
            "publication_warning", "manifest_sha256",
        ]).is_err()
    {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "export_encoding_failed", "public export unavailable");
    }
    for row in rows.into_iter().take(requested_limit.unwrap_or(i64::MAX) as usize) {
        let factual_review_status: String = row.get(6);
        if writer
            .serialize(V2ExportRow {
                facility_id: row.get(0),
                canonical_name: csv_safe_option(row.get(1)),
                country_code: csv_safe_value(row.get(2)),
                city: csv_safe_option(row.get(3)),
                category: csv_safe_value(row.get(4)),
                display_precision: csv_safe_value(row.get(5)),
                geometry_provenance: csv_safe_value(row.get(17)),
                factual_review_status: csv_safe_value(factual_review_status.clone()),
                privacy_screening_status: csv_safe_value(row.get(7)),
                project_approval: csv_safe_value(row.get(8)),
                reviewer_role: csv_safe_option(row.get(9)),
                source_type: csv_safe_value(row.get(10)),
                provenance_source_id: csv_safe_value(row.get(11)),
                provenance_source_name: csv_safe_value(row.get(12)),
                provenance_source_url: csv_safe_value(row.get(13)),
                provenance_retrieved_at: row.get(14),
                source_rights_status: csv_safe_value(row.get(15)),
                release_id: csv_safe_value(row.get(16)),
                release_profile: csv_safe_value(profile.to_string()),
                profile_notice: csv_safe_value(export_profile_notice(profile).to_string()),
                publication_warning: csv_safe_option(export_publication_warning(
                    profile,
                    &factual_review_status,
                )),
                manifest_sha256: csv_safe_value(manifest_sha256.clone()),
            })
            .is_err()
        {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "export_encoding_failed",
                "public export unavailable",
            );
        }
    }
    let body = match writer.into_inner() {
        Ok(body) => body,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "export_encoding_failed",
                "public export unavailable",
            );
        }
    };
    if transaction.commit().await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_failed",
            "V2 database transaction failed",
        );
    }
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", "text/csv; charset=utf-8")
        .header(
            "content-disposition",
            format!("attachment; filename=uec-v2-{profile}-locations.csv"),
        )
        .header("x-uec-release-id", release_id)
        .header("x-uec-export-profile", profile)
        .header("x-uec-manifest-sha256", manifest_sha256)
        .header("x-uec-data-product-version", "uec-public-data-product-v1")
        .header("x-uec-schema-version", "uec-location-projection-v1")
        .header("x-uec-export-total-count", total_count.to_string())
        .header("x-uec-export-returned-count", returned_count.min(total_count as usize).to_string())
        .header("x-uec-export-truncated", if truncated { "true" } else { "false" })
        .body(axum::body::Body::from(body))
        .unwrap()
        .into_response()
}

#[derive(Clone)]
pub struct ApiState {
    /// The public release/read-model pool. In production this role remains
    /// read-only and has no access to restricted contribution intake tables.
    pub database: Option<Pool>,
    /// Restricted contribution pool. It is deliberately distinct from the
    /// serving pool so intake writes cannot use the public release role.
    pub community_database: Option<Pool>,
    pub dev_preview_token: Option<String>,
    pub dev_test_release_id: Option<String>,
    pub dev_test_release_token: Option<String>,
}

/// Bump when tile properties or rendering semantics change.  Keeping it in
/// the key prevents an in-process deploy from serving bytes encoded for an
/// older frontend contract.
const REAL_PREVIEW_MVT_CONTRACT_VERSION: u8 = 1;
const REAL_PREVIEW_MVT_CACHE_TTL: Duration = Duration::from_secs(45);
const REAL_PREVIEW_MVT_CACHE_MAX_ENTRIES: usize = 768;
const REAL_PREVIEW_HIERARCHY_CACHE_MAX_ENTRIES: usize = 24;

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
struct RealPreviewMvtTileCacheKey {
    contract_version: u8,
    snapshot_boundary: String,
    source_id: Option<String>,
    cluster_cutoff_half_steps: u8,
    z: u8,
    x: u32,
    y: u32,
}

#[derive(Clone)]
struct RealPreviewMvtTileCacheEntry {
    bytes: Arc<[u8]>,
    inserted_at: Instant,
    last_used: u64,
}

struct RealPreviewMvtTileCacheInner {
    entries: HashMap<RealPreviewMvtTileCacheKey, RealPreviewMvtTileCacheEntry>,
    clock: u64,
}

/// A bounded LRU-ish tile-byte cache.  The lock only guards a HashMap lookup
/// or insertion; database work is always performed after it is released.
pub struct RealPreviewMvtTileCache {
    inner: StdMutex<RealPreviewMvtTileCacheInner>,
}

/// Private, process-local acceleration only. This is never an HTTP cache:
/// preview responses still carry `no-store` and no request credential is a
/// cache key. A process-level cache also keeps normal API state construction
/// simple for public routes that never touch the private tile projection.
static REAL_PREVIEW_MVT_TILE_CACHE: Lazy<RealPreviewMvtTileCache> =
    Lazy::new(RealPreviewMvtTileCache::default);

#[derive(Clone, Debug, Eq, Hash, PartialEq)]
struct RealPreviewHierarchyCacheKey {
    contract_version: u8,
    snapshot_boundary: String,
    source_id: Option<String>,
    cluster_cutoff_half_steps: u8,
    z: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct RealPreviewHierarchyFeature {
    feature_key: String,
    parent_key: Option<String>,
    kind: String,
    count: i32,
    precision: String,
    next_zoom: i32,
    x: f64,
    y: f64,
}

fn real_preview_hierarchy_tile_features(
    features: &[RealPreviewHierarchyFeature],
    zoom: u8,
    tile_x: u32,
    tile_y: u32,
) -> Vec<RealPreviewHierarchyFeature> {
    const WEB_MERCATOR_HALF_WORLD: f64 = std::f64::consts::PI * 6_378_137.0;
    let count = 2_f64.powi(i32::from(zoom));
    let tile_size = 2.0 * WEB_MERCATOR_HALF_WORLD / count;
    let buffer = tile_size * (512.0 / 4096.0);
    let min_x = -WEB_MERCATOR_HALF_WORLD + f64::from(tile_x) * tile_size - buffer;
    let max_x = min_x + tile_size + 2.0 * buffer;
    let max_y = WEB_MERCATOR_HALF_WORLD - f64::from(tile_y) * tile_size + buffer;
    let min_y = max_y - tile_size - 2.0 * buffer;
    let world_width = 2.0 * WEB_MERCATOR_HALF_WORLD;
    let mut selected = Vec::new();
    for feature in features {
        if feature.y < min_y || feature.y > max_y {
            continue;
        }
        if feature.x >= min_x && feature.x <= max_x {
            selected.push(feature.clone());
        } else if feature.x - world_width >= min_x && feature.x - world_width <= max_x {
            let mut wrapped = feature.clone();
            wrapped.x -= world_width;
            selected.push(wrapped);
        } else if feature.x + world_width >= min_x && feature.x + world_width <= max_x {
            let mut wrapped = feature.clone();
            wrapped.x += world_width;
            selected.push(wrapped);
        }
    }
    selected
}

#[derive(Clone)]
struct RealPreviewHierarchyCacheEntry {
    features: Arc<[RealPreviewHierarchyFeature]>,
    inserted_at: Instant,
}

#[derive(Default)]
struct RealPreviewHierarchyCache {
    inner: StdMutex<HashMap<RealPreviewHierarchyCacheKey, RealPreviewHierarchyCacheEntry>>,
}

static REAL_PREVIEW_CLUSTER_HIERARCHY_CACHE: Lazy<RealPreviewHierarchyCache> =
    Lazy::new(RealPreviewHierarchyCache::default);
static REAL_PREVIEW_CLUSTER_HIERARCHY_BUILD_LOCK: Lazy<Mutex<()>> =
    Lazy::new(|| Mutex::new(()));

impl RealPreviewHierarchyCache {
    fn get(&self, key: &RealPreviewHierarchyCacheKey) -> Option<Arc<[RealPreviewHierarchyFeature]>> {
        let mut inner = self.inner.lock().expect("MVT hierarchy cache lock is not poisoned");
        let now = Instant::now();
        inner.retain(|_, entry| now.duration_since(entry.inserted_at) <= REAL_PREVIEW_MVT_CACHE_TTL);
        inner.get(key).map(|entry| Arc::clone(&entry.features))
    }

    fn insert(
        &self,
        key: RealPreviewHierarchyCacheKey,
        features: Vec<RealPreviewHierarchyFeature>,
    ) -> Arc<[RealPreviewHierarchyFeature]> {
        let mut inner = self.inner.lock().expect("MVT hierarchy cache lock is not poisoned");
        if inner.len() >= REAL_PREVIEW_HIERARCHY_CACHE_MAX_ENTRIES {
            if let Some(oldest) = inner.iter().min_by_key(|(_, entry)| entry.inserted_at).map(|(key, _)| key.clone()) {
                inner.remove(&oldest);
            }
        }
        let features: Arc<[RealPreviewHierarchyFeature]> = Arc::from(features);
        inner.insert(key, RealPreviewHierarchyCacheEntry { features: Arc::clone(&features), inserted_at: Instant::now() });
        features
    }
}

#[derive(Clone)]
struct RealPreviewClusterMember {
    feature_key: String,
    kind: String,
    source_id: Option<String>,
    precision: String,
    weight: i32,
    x: f64,
    y: f64,
}

fn real_preview_cells_are_neighbors(cell_x: i64, cell_y: i64, other_x: i64, other_y: i64, cell_size: f64, radius: f64) -> bool {
    let gap_x = (cell_x.abs_diff(other_x).saturating_sub(1) as f64) * cell_size;
    let gap_y = (cell_y.abs_diff(other_y).saturating_sub(1) as f64) * cell_size;
    gap_x * gap_x + gap_y * gap_y <= radius * radius
}

fn real_preview_find_cluster_root(parents: &mut [usize], mut index: usize) -> usize {
    while parents[index] != index {
        parents[index] = parents[parents[index]];
        index = parents[index];
    }
    index
}

fn real_preview_union_clusters(parents: &mut [usize], first: usize, second: usize) {
    let left = real_preview_find_cluster_root(parents, first);
    let right = real_preview_find_cluster_root(parents, second);
    if left != right {
        let (root, child) = if left < right { (left, right) } else { (right, left) };
        parents[child] = root;
    }
}

fn real_preview_opaque_key(namespace: &str, value: &str) -> String {
    let digest = Sha256::digest(format!("{namespace}:{value}").as_bytes());
    digest[..16].iter().map(|byte| format!("{byte:02x}")).collect()
}

fn real_preview_build_cluster_features(
    mut members: Vec<RealPreviewClusterMember>,
    radius: f64,
    zoom: u8,
) -> Vec<RealPreviewHierarchyFeature> {
    members.sort_by(|left, right| left.feature_key.cmp(&right.feature_key));
    if members.is_empty() || !radius.is_finite() || radius <= 0.0 {
        return Vec::new();
    }
    // Cells are only an acceleration structure, not cluster boundaries. A
    // cell diagonal is <= radius, so every member of a dense cell is connected;
    // neighboring cells are joined only after an exact distance test.
    let cell_size = radius / std::f64::consts::SQRT_2;
    let cells: Vec<_> = members.iter().map(|member| ((member.x / cell_size).floor() as i64, (member.y / cell_size).floor() as i64)).collect();
    let mut buckets: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (index, cell) in cells.iter().copied().enumerate() {
        buckets.entry(cell).or_default().push(index);
    }
    let mut core = vec![false; members.len()];
    for (cell, bucket) in &buckets {
        if bucket.len() >= 3 {
            for index in bucket { core[*index] = true; }
            continue;
        }
        for index in bucket {
            let point = &members[*index];
            let mut neighbor_count = 0;
            for dx in -2..=2 {
                for dy in -2..=2 {
                    if !real_preview_cells_are_neighbors(cell.0, cell.1, cell.0 + dx, cell.1 + dy, cell_size, radius) { continue; }
                    if let Some(neighbors) = buckets.get(&(cell.0 + dx, cell.1 + dy)) {
                        for other in neighbors {
                            let candidate = &members[*other];
                            let x = candidate.x - point.x;
                            let y = candidate.y - point.y;
                            if x * x + y * y <= radius * radius {
                                neighbor_count += 1;
                                if neighbor_count >= 3 { core[*index] = true; break; }
                            }
                        }
                    }
                    if core[*index] { break; }
                }
                if core[*index] { break; }
            }
        }
    }
    let mut parents: Vec<_> = (0..members.len()).collect();
    let mut ordered_cells: Vec<_> = buckets.keys().copied().collect();
    ordered_cells.sort_unstable();
    let mut cell_representatives = HashMap::new();
    for cell in &ordered_cells {
        let Some(bucket) = buckets.get(cell) else { continue; };
        let mut representative = None;
        for index in bucket {
            if core[*index] {
                if let Some(first) = representative {
                    real_preview_union_clusters(&mut parents, first, *index);
                } else {
                    representative = Some(*index);
                }
            }
        }
        if let Some(representative) = representative { cell_representatives.insert(*cell, representative); }
    }
    for cell in &ordered_cells {
        let Some(&representative) = cell_representatives.get(cell) else { continue; };
        for dx in -2..=2 {
            for dy in -2..=2 {
                let neighbor_cell = (cell.0 + dx, cell.1 + dy);
                if neighbor_cell <= *cell || !real_preview_cells_are_neighbors(cell.0, cell.1, neighbor_cell.0, neighbor_cell.1, cell_size, radius) { continue; }
                let Some(&neighbor_representative) = cell_representatives.get(&neighbor_cell) else { continue; };
                let first_bucket = &buckets[cell];
                let second_bucket = &buckets[&neighbor_cell];
                let mut connected = false;
                'pairs: for first in first_bucket.iter().filter(|index| core[**index]) {
                    for second in second_bucket.iter().filter(|index| core[**index]) {
                        let dx = members[*first].x - members[*second].x;
                        let dy = members[*first].y - members[*second].y;
                        if dx * dx + dy * dy <= radius * radius {
                            connected = true;
                            break 'pairs;
                        }
                    }
                }
                if connected { real_preview_union_clusters(&mut parents, representative, neighbor_representative); }
            }
        }
    }
    let mut assignments = vec![None; members.len()];
    for index in 0..members.len() {
        if core[index] {
            assignments[index] = Some(real_preview_find_cluster_root(&mut parents, index));
            continue;
        }
        let cell = cells[index];
        let point = &members[index];
        'neighbor_cells: for dx in -2..=2 {
            for dy in -2..=2 {
                let neighbor_cell = (cell.0 + dx, cell.1 + dy);
                if !real_preview_cells_are_neighbors(cell.0, cell.1, neighbor_cell.0, neighbor_cell.1, cell_size, radius) { continue; }
                let Some(bucket) = buckets.get(&neighbor_cell) else { continue; };
                for neighbor in bucket {
                    if !core[*neighbor] { continue; }
                    let adjacent = &members[*neighbor];
                    let distance_x = point.x - adjacent.x;
                    let distance_y = point.y - adjacent.y;
                    if distance_x * distance_x + distance_y * distance_y <= radius * radius {
                        assignments[index] = Some(real_preview_find_cluster_root(&mut parents, *neighbor));
                        break 'neighbor_cells;
                    }
                }
            }
        }
    }
    let mut grouped: HashMap<usize, Vec<usize>> = HashMap::new();
    for (index, root) in assignments.iter().enumerate() {
        if let Some(root) = root { grouped.entry(*root).or_default().push(index); }
    }
    let mut output = Vec::with_capacity(grouped.len() + members.len());
    for indexes in grouped.values() {
        let mut sorted_keys: Vec<_> = indexes.iter().map(|index| members[*index].feature_key.as_str()).collect();
        sorted_keys.sort_unstable();
        let min_key = sorted_keys.first().copied().unwrap_or_default();
        let max_key = sorted_keys.last().copied().unwrap_or_default();
        let mut sum_x = 0.0;
        let mut sum_y = 0.0;
        let mut represented = 0_i32;
        for index in indexes {
            sum_x += members[*index].x;
            sum_y += members[*index].y;
            represented += members[*index].weight;
        }
        let feature_key = real_preview_opaque_key("cluster", &format!("{min_key}:{max_key}:{}:{zoom}", indexes.len()));
        output.push(RealPreviewHierarchyFeature {
            feature_key,
            parent_key: None,
            kind: "cluster".into(),
            count: represented,
            precision: "mixed_location_cluster".into(),
            next_zoom: i32::from(zoom.saturating_add(1).min(14)),
            x: sum_x / indexes.len() as f64,
            y: sum_y / indexes.len() as f64,
        });
    }
    for (index, root) in assignments.iter().enumerate() {
        if root.is_some() { continue; }
        let member = &members[index];
        let precision = if member.source_id.as_deref() == Some("us.fsis") && member.precision == "source-provided" {
            "source_provided_unverified"
        } else if member.kind == "city_reference" {
            &member.precision
        } else {
            real_preview_coordinate_precision(
                member.source_id.as_deref().unwrap_or_default(),
                Some(member.precision.as_str()),
            )
        };
        output.push(RealPreviewHierarchyFeature {
            feature_key: member.feature_key.clone(),
            parent_key: None,
            kind: member.kind.clone(),
            count: member.weight,
            precision: precision.to_owned(),
            next_zoom: i32::from(zoom.saturating_add(1).min(14)),
            x: member.x,
            y: member.y,
        });
    }
    output.sort_by(|left, right| left.feature_key.cmp(&right.feature_key));
    output
}

async fn get_or_build_real_preview_cluster_hierarchy(
    client: &tokio_postgres::Client,
    key: RealPreviewHierarchyCacheKey,
    cluster_radius: f64,
) -> Option<Arc<[RealPreviewHierarchyFeature]>> {
    if let Some(features) = REAL_PREVIEW_CLUSTER_HIERARCHY_CACHE.get(&key) {
        return Some(features);
    }
    let _build_guard = REAL_PREVIEW_CLUSTER_HIERARCHY_BUILD_LOCK.lock().await;
    if let Some(features) = REAL_PREVIEW_CLUSTER_HIERARCHY_CACHE.get(&key) {
        return Some(features);
    }
    let sql = r#"
WITH sources AS (
  SELECT source_id FROM real_preview.source_preview_runs
  UNION
  SELECT source_id FROM real_preview.source_manifests
),
latest AS (
  SELECT sources.source_id,
         COALESCE(
           (SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run
            WHERE run.source_id = sources.source_id
            ORDER BY run.created_at DESC, run.run_id DESC LIMIT 1),
           (SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest
            WHERE manifest.source_id = sources.source_id
            ORDER BY manifest.retrieved_at DESC, manifest.snapshot_sha256 DESC LIMIT 1)
         ) AS snapshot_sha256
  FROM sources
),
placeable AS (
  SELECT c.candidate_id::text AS candidate_id, c.source_id, c.location_class,
         COALESCE(c.coordinate_precision,'') AS coordinate_precision,
         c.display_geometry_source,
         CASE WHEN c.display_geometry_source IS NULL THEN c.longitude ELSE c.display_longitude END AS longitude,
         CASE WHEN c.display_geometry_source IS NULL THEN c.latitude ELSE c.display_latitude END AS latitude
  FROM real_preview.candidates c
  WHERE c.default_map_scope = true
    AND c.location_class IN ('numeric_source_coordinate','city_postal')
    AND (
      (c.display_geometry_source IS NULL AND c.longitude BETWEEN -180 AND 180
       AND c.latitude BETWEEN -90 AND 90 AND (c.longitude <> 0 OR c.latitude <> 0))
      OR (c.display_geometry_source IS NOT NULL AND c.display_longitude BETWEEN -180 AND 180
          AND c.display_latitude BETWEEN -90 AND 90
          AND (c.display_longitude <> 0 OR c.display_latitude <> 0))
    )
    AND (c.source_id, c.snapshot_sha256) IN (SELECT source_id, snapshot_sha256 FROM latest)
    AND ($1::text IS NULL OR c.source_id = $1)
),
numeric AS (
  SELECT candidate_id, source_id, coordinate_precision, longitude, latitude
  FROM placeable WHERE display_geometry_source IS NULL OR location_class='numeric_source_coordinate'
),
reference_points AS (
  SELECT longitude, latitude, count(*)::integer AS count,
         CASE WHEN bool_and(display_geometry_source LIKE '%approximate locality reference; not facility coordinates%')
              THEN 'locality_reference_coarse'::text
              ELSE 'city_reference_approximate'::text END AS precision
  FROM placeable
  WHERE display_geometry_source IS NOT NULL AND location_class<>'numeric_source_coordinate'
  GROUP BY longitude, latitude
)
SELECT candidate_id,source_id,location_class,coordinate_precision,display_geometry_source,longitude,latitude
FROM placeable
ORDER BY candidate_id
"#;
    let rows = client.query(sql, &[&key.source_id]).await.ok()?;
    let mut members = Vec::with_capacity(rows.len());
    let mut references: HashMap<(u64, u64), (f64, f64, i32, bool)> = HashMap::new();
    for row in rows {
        let candidate_id: String = row.get(0);
        let source_id: String = row.get(1);
        let location_class: String = row.get(2);
        let coordinate_precision: String = row.get(3);
        let display_geometry_source: Option<String> = row.get(4);
        let longitude: f64 = row.get(5);
        let latitude: f64 = row.get(6);
        let latitude = latitude.clamp(-85.05112878, 85.05112878).to_radians();
        let x = longitude.to_radians() * 6_378_137.0;
        let y = (std::f64::consts::FRAC_PI_4 + latitude / 2.0).tan().ln() * 6_378_137.0;
        if real_preview_map_geometry_kind(&location_class) == "source_coordinate" {
            members.push(RealPreviewClusterMember {
                feature_key: candidate_id,
                kind: "source_coordinate".into(),
                source_id: Some(source_id),
                precision: coordinate_precision,
                weight: 1,
                x,
                y,
            });
        } else if let Some(display_source) = display_geometry_source {
            let entry = references.entry((longitude.to_bits(), row.get::<_, f64>(6).to_bits()))
                .or_insert((x, y, 0, true));
            entry.2 += 1;
            entry.3 &= display_source.contains("approximate locality reference; not facility coordinates");
        }
    }
    for ((longitude_bits, latitude_bits), (x, y, count, all_locality)) in references {
        let longitude = f64::from_bits(longitude_bits);
        let latitude = f64::from_bits(latitude_bits);
        members.push(RealPreviewClusterMember {
            feature_key: real_preview_opaque_key("city-reference", &format!("{longitude:.12}:{latitude:.12}")),
            kind: "city_reference".into(),
            source_id: None,
            precision: if all_locality { "locality_reference_coarse" } else { "city_reference_approximate" }.into(),
            weight: count,
            x,
            y,
        });
    }
    let features = real_preview_build_cluster_features(members, cluster_radius, key.z);
    Some(REAL_PREVIEW_CLUSTER_HIERARCHY_CACHE.insert(key, features))
}

impl Default for RealPreviewMvtTileCache {
    fn default() -> Self {
        Self {
            inner: StdMutex::new(RealPreviewMvtTileCacheInner {
                entries: HashMap::new(),
                clock: 0,
            }),
        }
    }
}

impl RealPreviewMvtTileCache {
    fn get(&self, key: &RealPreviewMvtTileCacheKey) -> Option<Arc<[u8]>> {
        let mut inner = self.inner.lock().expect("MVT tile cache lock is not poisoned");
        let now = Instant::now();
        if inner
            .entries
            .get(key)
            .is_some_and(|entry| now.duration_since(entry.inserted_at) > REAL_PREVIEW_MVT_CACHE_TTL)
        {
            inner.entries.remove(key);
            return None;
        }
        inner.clock = inner.clock.wrapping_add(1);
        let clock = inner.clock;
        inner.entries.get_mut(key).map(|entry| {
            entry.last_used = clock;
            Arc::clone(&entry.bytes)
        })
    }

    fn insert(&self, key: RealPreviewMvtTileCacheKey, bytes: Vec<u8>) -> Arc<[u8]> {
        let mut inner = self.inner.lock().expect("MVT tile cache lock is not poisoned");
        inner.clock = inner.clock.wrapping_add(1);
        let bytes: Arc<[u8]> = bytes.into();
        let clock = inner.clock;
        inner.entries.insert(
            key,
            RealPreviewMvtTileCacheEntry {
                bytes: Arc::clone(&bytes),
                inserted_at: Instant::now(),
                last_used: clock,
            },
        );
        if inner.entries.len() > REAL_PREVIEW_MVT_CACHE_MAX_ENTRIES {
            if let Some(oldest) = inner
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.last_used)
                .map(|(key, _)| key.clone())
            {
                inner.entries.remove(&oldest);
            }
        }
        bytes
    }
}

#[derive(Deserialize)]
pub struct RealPreviewPageParams {
    pub cursor: Option<uuid::Uuid>,
    pub limit: Option<i64>,
    pub q: Option<String>,
    pub source_id: Option<String>,
    pub default_map_scope: Option<bool>,
    /// Comma-separated taxonomy primary keys; multiple values use OR semantics.
    pub category_keys: Option<String>,
}

#[derive(Deserialize)]
pub struct RealPreviewViewportParams {
    pub west: f64,
    pub south: f64,
    pub east: f64,
    pub north: f64,
    pub cursor: Option<uuid::Uuid>,
    pub limit: Option<i64>,
    pub source_id: Option<String>,
}

/// The tile route intentionally accepts only a small, source-shaped selector.
/// It is never reflected into a response and is still passed as a bound SQL
/// parameter.  This keeps the private map source from becoming a general
/// purpose query surface.
#[derive(Deserialize)]
pub struct RealPreviewTileParams {
    pub source_id: Option<String>,
    pub cluster_cutoff: Option<f64>,
}

/// Compact private map payload used by the browser's local cluster index.
/// Numeric candidates remain one feature each; coarse administrative places
/// are grouped by reference geometry and source so source filters preserve
/// their represented weight.
#[derive(Deserialize)]
pub struct RealPreviewMapFeedParams {
    pub source_id: Option<String>,
}

const REAL_PREVIEW_MAP_FEED_MAX_FEATURES: i64 = 200_000;

// Keep the per-candidate taxonomy projection in the same SQL query as the
// list/detail response. This avoids an N+1 request/query path and preserves
// latest-set semantics while remaining additive to the legacy scalar field.
const REAL_PREVIEW_TAXONOMY_SELECT_SQL: &str = r#"
, COALESCE((
    SELECT s.display_category
    FROM real_preview.candidate_taxonomy_assignment_sets s
    WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
    ORDER BY s.created_at DESC,s.assignment_set_id DESC LIMIT 1
  ), CASE WHEN candidate.category = ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified']::text[])
       THEN candidate.category ELSE 'unclassified' END) AS taxonomy_display_category
, COALESCE((
    SELECT array_agg(DISTINCT a.primary_key ORDER BY a.primary_key)
    FROM real_preview.candidate_taxonomy_assignment_sets s
    JOIN real_preview.candidate_taxonomy_assignments a USING (assignment_set_id)
    WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
      AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer
        WHERE newer.candidate_id=s.candidate_id AND newer.taxonomy_version=s.taxonomy_version
          AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
  ), CASE WHEN candidate.category = ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified']::text[])
       THEN ARRAY[candidate.category] ELSE ARRAY['unclassified']::text[] END) AS taxonomy_primary_categories
, COALESCE((
    SELECT jsonb_agg(DISTINCT jsonb_build_object('key',a.leaf_key,'label',COALESCE(a.leaf_label,a.leaf_key)))
    FROM real_preview.candidate_taxonomy_assignment_sets s
    JOIN real_preview.candidate_taxonomy_assignments a USING (assignment_set_id)
    WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
      AND a.leaf_key IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer
        WHERE newer.candidate_id=s.candidate_id AND newer.taxonomy_version=s.taxonomy_version
          AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
  ), '[]'::jsonb)::text AS taxonomy_leaf_activities_json
, COALESCE((
    SELECT jsonb_agg(jsonb_build_object('primary_key',a.primary_key,'leaf_key',a.leaf_key,'leaf_label',a.leaf_label,
      'source_code_reference',a.source_code_reference,'source_label_reference',a.source_label_reference,
      'source_code',a.source_code,'source_label',a.source_label,'method',a.mapping_method,
      'status',a.mapping_status,'taxonomy_version',s.taxonomy_version,
      'crosswalk_version',s.crosswalk_version,'ruleset_version',s.ruleset_version)
      ORDER BY a.assignment_ordinal)
    FROM real_preview.candidate_taxonomy_assignment_sets s
    JOIN real_preview.candidate_taxonomy_assignments a USING (assignment_set_id)
    WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
      AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer
        WHERE newer.candidate_id=s.candidate_id AND newer.taxonomy_version=s.taxonomy_version
          AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
  ), '[]'::jsonb)::text AS taxonomy_assignments_json
"#;

/// Resolves a deliberately opaque administrative-reference key emitted by the
/// MVT projection.  The key is only meaningful to this private preview
/// endpoint; the tile continues to carry no member payload.
#[derive(Deserialize)]
pub struct RealPreviewReferenceParams {
    pub cursor: Option<uuid::Uuid>,
    pub limit: Option<i64>,
    pub source_id: Option<String>,
}

fn real_preview_response(status: StatusCode, body: Value) -> Response<axum::body::Body> {
    let mut response = (status, Json(body)).into_response();
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    response
}

fn real_preview_tile_response(status: StatusCode, bytes: Vec<u8>) -> Response<axum::body::Body> {
    Response::builder()
        .status(status)
        .header(axum::http::header::CONTENT_TYPE, "application/vnd.mapbox-vector-tile")
        .header(axum::http::header::CACHE_CONTROL, "no-store")
        .body(axum::body::Body::from(bytes))
        .expect("a static private-preview tile response is valid")
}

fn real_preview_error(
    status: StatusCode,
    code: &'static str,
    message: &'static str,
) -> Response<axum::body::Body> {
    real_preview_response(
        status,
        json!({"api_version":"real-preview-v1","error":{"code":code,"message":message}}),
    )
}

fn real_preview_authorized(
    state: &ApiState,
    headers: &HeaderMap,
) -> Result<(), Response<axum::body::Body>> {
    let Some(expected) = state.dev_preview_token.as_deref() else {
        return Err(real_preview_error(
            StatusCode::NOT_FOUND,
            "preview_unavailable",
            "private preview unavailable",
        ));
    };
    if expected.len() < 32 {
        return Err(real_preview_error(
            StatusCode::NOT_FOUND,
            "preview_unavailable",
            "private preview unavailable",
        ));
    }
    if !preview_request_is_local(headers) {
        return Err(real_preview_error(
            StatusCode::FORBIDDEN,
            "loopback_required",
            "private preview requires loopback host and origin",
        ));
    }
    let Some(provided) = headers
        .get(DEV_PREVIEW_TOKEN_HEADER)
        .and_then(|value| value.to_str().ok())
    else {
        return Err(real_preview_error(
            StatusCode::UNAUTHORIZED,
            "authentication_required",
            "private preview authentication required",
        ));
    };
    if !constant_time_token_matches(expected, provided) {
        return Err(real_preview_error(
            StatusCode::UNAUTHORIZED,
            "authentication_failed",
            "private preview authentication failed",
        ));
    }
    Ok(())
}

fn real_preview_unavailable() -> Response<axum::body::Body> {
    real_preview_error(
        StatusCode::SERVICE_UNAVAILABLE,
        "preview_unavailable",
        "private preview data unavailable",
    )
}

fn real_preview_https_url(value: Option<String>) -> Option<String> {
    let value = value?;
    if value.len() > 2048 || value.chars().any(char::is_control) {
        return None;
    }
    let uri = value.parse::<axum::http::Uri>().ok()?;
    let authority = uri.authority()?;
    if uri.scheme_str() != Some("https")
        || authority.host().is_empty()
        || authority.as_str().contains('@')
    {
        return None;
    }
    Some(value)
}

fn real_preview_candidate(row: &tokio_postgres::Row, include_facility_address: bool) -> Value {
    let stored_kind: String = row.get("location_class");
    let stored_latitude: Option<f64> = row.get("latitude");
    let stored_longitude: Option<f64> = row.get("longitude");
    let city: Option<String> = row.get("city");
    let postal_code: Option<String> = row.get("postal_code");
    let display_latitude: Option<f64> = row.get("display_latitude");
    let display_longitude: Option<f64> = row.get("display_longitude");
    let display_geometry_source: Option<String> = row.get("display_geometry_source");
    let coordinate_method: Option<String> = row.get("coordinate_method");
    let coordinate_provider: Option<String> = row.get("coordinate_provider");
    let coordinate_confidence: Option<f64> = row.get("coordinate_confidence");
    let coordinate_confidence_band: Option<String> = row.get("coordinate_confidence_band");
    let (kind, latitude, longitude) = safe_real_preview_location(
        &stored_kind,
        city.as_deref()
            .is_some_and(|value| !value.trim().is_empty()),
        postal_code
            .as_deref()
            .is_some_and(|value| !value.trim().is_empty()),
        stored_latitude,
        stored_longitude,
    );
    let is_provider_display = kind == "city_postal"
        && display_geometry_source.as_deref().is_some_and(|value| value.starts_with("Geoapify;"))
        && safe_real_preview_location("numeric_source_coordinate", false, false, display_latitude, display_longitude).1.is_some();
    let provider_disclosure = is_provider_display
        .then(|| real_preview_provider_display_disclosure(display_geometry_source.as_deref()))
        .flatten();
    let is_city_reference = kind == "city_postal"
        && !is_provider_display
        && display_geometry_source.is_some()
        && safe_real_preview_location("numeric_source_coordinate", false, false, display_latitude, display_longitude).1.is_some();
    let reference_disclosure = is_city_reference
        .then(|| real_preview_reference_disclosure(display_geometry_source.as_deref()));
    let coordinate_provenance = if is_city_reference || is_provider_display {
        display_geometry_source.clone()
    } else {
        coordinate_provider.as_ref().map(|provider| format!(
            "{provider}; source-supplied coordinate; precision unverified"
        ))
    };
    let preview_label = if let Some((_, label, _)) = provider_disclosure {
        label
    } else if is_city_reference {
        "Approximate city location — not a facility point; private preview only"
    } else if coordinate_method.as_deref() == Some("source_coordinate") {
        "Official source coordinate — positional precision unspecified; private preview only"
    } else if row.get::<_, String>("source_id") == "us.fsis"
        && row.get::<_, Option<String>>("coordinate_precision").as_deref() == Some("source-provided")
    {
        "FSIS source-provided coordinate — precision unverified; private rehearsal only; not approved or published"
    } else {
        "Private real V2 candidate — not project-approved or published"
    };
    let candidate_id: uuid::Uuid = row.get("candidate_id");
    let mut result = json!({
        "candidate_id": candidate_id,
        "display_name": row.get::<_, Option<String>>("display_name"),
        "activity_label": row.get::<_, Option<String>>("activity_label"),
        "category": row.get::<_, Option<String>>("category"),
        "activity_categories": row.get::<_, Vec<String>>("activity_categories"),
        "source_activity_codes": row.get::<_, Vec<String>>("source_activity_codes"),
        "source_activity_labels": row.get::<_, Vec<String>>("source_activity_labels"),
        "activity_mapping_status": row.get::<_, String>("activity_mapping_status"),
        "taxonomy_display_category": row.get::<_, String>("taxonomy_display_category"),
        "taxonomy_primary_categories": row.get::<_, Vec<String>>("taxonomy_primary_categories"),
        "taxonomy_leaf_activities": serde_json::from_str(row.get::<_, String>("taxonomy_leaf_activities_json").as_str()).unwrap_or_else(|_| json!([])),
        "taxonomy_assignments": serde_json::from_str(row.get::<_, String>("taxonomy_assignments_json").as_str()).unwrap_or_else(|_| json!([])),
        "classification_ruleset_version": row.get::<_, Option<String>>("classification_ruleset_version"),
        "activity_source": row.get::<_, Option<String>>("activity_source"),
        "source_name": row.get::<_, Option<String>>("source_name"),
        "source_record_id": candidate_id,
        "source_url": real_preview_https_url(row.get::<_, Option<String>>("source_url")),
        "source_record_url": real_preview_https_url(row.get::<_, Option<String>>("source_record_url")),
        "retrieved_at": row.get::<_, chrono::DateTime<chrono::Utc>>("retrieved_at"),
        "observed_at": row.get::<_, Option<chrono::DateTime<chrono::Utc>>>("observed_at"),
        "evidence_summary": row.get::<_, Option<String>>("evidence_summary"),
        "source_id": row.get::<_, String>("source_id"),
        "location_class": kind,
        "display_precision": if let Some((precision, _, _)) = provider_disclosure {
            precision
        } else if kind == "numeric_source_coordinate" {
            real_preview_coordinate_precision(
                row.get::<_, String>("source_id").as_str(),
                row.get::<_, Option<String>>("coordinate_precision").as_deref(),
            )
        } else if let Some((display_precision, _, _)) = reference_disclosure { display_precision } else { "city_postal_coarse" },
        "country_code": row.get::<_, Option<String>>("country_code"),
        "default_map_scope": row.get::<_, bool>("default_map_scope"),
        "map_scope_reason": row.get::<_, Option<String>>("map_scope_reason"),
        "city": city,
        "postal_code": postal_code,
        "latitude": if is_city_reference || is_provider_display { display_latitude } else { latitude },
        "longitude": if is_city_reference || is_provider_display { display_longitude } else { longitude },
        "coordinate_precision": if let Some((precision, _, _)) = provider_disclosure { Some(precision.to_string()) } else if let Some((_, coordinate_precision, _)) = reference_disclosure { Some(coordinate_precision.to_string()) } else if stored_kind == "numeric_source_coordinate" && kind != stored_kind { None::<String> } else { row.get::<_, Option<String>>("coordinate_precision") },
        "coordinate_provenance": coordinate_provenance,
        "coordinate_confidence_basis": if coordinate_provider.as_deref() == Some("Geoapify") {
            Some("Geoapify rank.confidence; the 0.90 threshold is a matching heuristic, not a probability or factual review")
        } else {
            None::<&str>
        },
        "coordinate_review_status": if let Some((_, _, status)) = provider_disclosure { status } else if let Some((_, _, review_status)) = reference_disclosure { review_status } else if coordinate_method.as_deref() == Some("source_coordinate") { "source_coordinate_precision_disclosed" } else if kind == "numeric_source_coordinate" { "pending_human_privacy_review" } else { "coarse_non_point" },
        "factual_review_status": "not_reviewed",
        "privacy_screening_status": "pending",
        "project_approval": false,
        "publication_status": "not_published",
        "preview_label": preview_label
    });
    if let Some(fields) = result.as_object_mut() {
        if include_facility_address {
            fields.insert("facility_address".into(), json!(row.get::<_, Option<String>>("facility_address")));
        }
        fields.insert("coordinate_method".into(), json!(coordinate_method));
        fields.insert("coordinate_provider".into(), json!(coordinate_provider));
        fields.insert("coordinate_confidence".into(), json!(coordinate_confidence));
        fields.insert("coordinate_confidence_band".into(), json!(coordinate_confidence_band));
    }
    result
}

fn real_preview_coordinate_precision(source_id: &str, precision: Option<&str>) -> &'static str {
    match (source_id, precision) {
        ("us.fsis", Some("source-provided")) => "source_provided_unverified",
        (_, Some("numeric" | "exact" | "source_numeric" | "source_coordinates" | "facility_coordinate")) => "source_numeric_pending_review",
        _ => "approximate_source_precision_unknown_pending_review",
    }
}

fn real_preview_map_geometry_kind(location_class: &str) -> &'static str {
    if location_class == "numeric_source_coordinate" {
        "source_coordinate"
    } else {
        "city_reference"
    }
}

fn real_preview_reference_disclosure(source: Option<&str>) -> (&'static str, &'static str, &'static str) {
    if source.is_some_and(|value| value.contains("approximate locality reference; not facility coordinates")) {
        ("locality_reference_coarse", "locality_reference_coarse", "locality_reference_not_facility_or_centroid")
    } else {
        ("city_reference_approximate", "administrative-reference-centre-approximate", "approximate_city_location_not_facility_point")
    }
}

fn real_preview_provider_display_disclosure(source: Option<&str>) -> Option<(&'static str, &'static str, &'static str)> {
    let source = source?;
    if source.contains("approximate city point") {
        Some((
            "provider_locality_approximate",
            "Approximate Geoapify city location — not a facility point; private preview only",
            "approximate_provider_locality_private_display",
        ))
    } else if source.starts_with("Geoapify;") {
        Some((
            "provider_address_point_high_confidence",
            "Private preview Geoapify address match — high-confidence heuristic; not project-approved or published",
            "automated_high_confidence_private_display",
        ))
    } else {
        None
    }
}

const REAL_PREVIEW_LATEST_SNAPSHOT: &str = "candidate.snapshot_sha256 = COALESCE((SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run WHERE run.source_id=candidate.source_id ORDER BY run.created_at DESC,run.run_id DESC LIMIT 1),(SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest WHERE manifest.source_id=candidate.source_id ORDER BY manifest.retrieved_at DESC,manifest.snapshot_sha256 DESC LIMIT 1))";
const REAL_PREVIEW_SNAPSHOT_BOUNDARY_SQL: &str = "WITH sources AS (SELECT source_id FROM real_preview.source_preview_runs UNION SELECT source_id FROM real_preview.source_manifests), latest AS (SELECT sources.source_id,COALESCE((SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run WHERE run.source_id=sources.source_id ORDER BY run.created_at DESC,run.run_id DESC LIMIT 1),(SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest WHERE manifest.source_id=sources.source_id ORDER BY manifest.retrieved_at DESC,manifest.snapshot_sha256 DESC LIMIT 1)) AS snapshot_sha256 FROM sources) SELECT COALESCE(string_agg(source_id || ':' || snapshot_sha256, ',' ORDER BY source_id), 'no-snapshots') || ':display:' || real_preview.display_evidence_revision() FROM latest";

fn safe_real_preview_location(
    stored_kind: &str,
    has_city: bool,
    has_postal: bool,
    latitude: Option<f64>,
    longitude: Option<f64>,
) -> (String, Option<f64>, Option<f64>) {
    let usable_numeric = latitude.zip(longitude).is_some_and(|(lat, lon)| {
        lat.is_finite()
            && lon.is_finite()
            && (-90.0..=90.0).contains(&lat)
            && (-180.0..=180.0).contains(&lon)
            && (lat != 0.0 || lon != 0.0)
    });
    match (stored_kind, usable_numeric) {
        ("numeric_source_coordinate", true) => (stored_kind.to_owned(), latitude, longitude),
        ("numeric_source_coordinate", false) if has_city || has_postal => {
            ("city_postal".into(), None, None)
        }
        ("numeric_source_coordinate", false) => ("unmapped_private_observation".into(), None, None),
        ("city_postal", _) if has_city || has_postal => ("city_postal".into(), None, None),
        ("city_postal", _) => ("unmapped_private_observation".into(), None, None),
        _ => (stored_kind.to_owned(), None, None),
    }
}

fn valid_real_preview_tile_source(value: Option<&str>) -> bool {
    value.is_none_or(|source| {
        !source.is_empty()
            && source.len() <= 128
            && source
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'.' | b'-' | b'_'))
    })
}

fn parse_real_preview_taxonomy_categories(value: Option<&str>) -> Result<Option<Vec<String>>, ()> {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    if value.len() > 512 {
        return Err(());
    }
    let mut categories = Vec::new();
    for category in value.split(',').map(str::trim) {
        if !V2_TAXONOMY_PRIMARY_CATEGORIES.contains(&category) {
            return Err(());
        }
        if !categories.iter().any(|existing| existing == category) {
            categories.push(category.to_string());
        }
    }
    if categories.is_empty() || categories.len() > V2_TAXONOMY_PRIMARY_CATEGORIES.len() {
        return Err(());
    }
    Ok(Some(categories))
}

fn valid_real_preview_cluster_cutoff(value: f64) -> bool {
    value.is_finite() && (4.0..=14.0).contains(&value) && (value * 2.0).fract() == 0.0
}

fn valid_real_preview_reference_key(value: &str) -> bool {
    value.len() == 32 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// Screen-scale divisor for the organic low-zoom density radius. It controls
/// cluster size without partitioning points into visible grid cells.
const REAL_PREVIEW_CLUSTER_RADIUS_DIVISOR: f64 = 8.0;

/// A development-only, lightweight MVT projection for the local private
/// preview.  It deliberately contains neither candidate display fields nor
/// source payload. At low zooms every placeable record contributes to one
/// deterministic WebMercator hierarchy, including administrative references.
/// Once that hierarchy resolves, those references remain labelled aggregates
/// rather than being silently promoted to facility points.
pub async fn get_real_preview_map_tile_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path((z, x, y)): Path<(u8, u32, u32)>,
    Query(params): Query<RealPreviewTileParams>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    // z=14 is intentionally the endpoint ceiling.  Above it MapLibre can
    // overzoom the last tile while a selected candidate obtains its complete
    // detail from the existing detail route.
    if z > 14 || x >= (1_u32 << z) || y >= (1_u32 << z)
        || !valid_real_preview_tile_source(params.source_id.as_deref())
        || params.cluster_cutoff.is_some_and(|cutoff| !valid_real_preview_cluster_cutoff(cutoff))
    {
        return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_map_tile",
            "tile coordinates or source filter are invalid",
        );
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };

    // A tile is valid only for the newest source snapshot(s). Resolve that
    // small boundary before looking up bytes, so an import naturally selects a
    // fresh cache namespace without a cache-wide purge or mutable database
    // coordination. The boundary never leaves this process.
    let snapshot_boundary: String = match client
        .query_one(
            "WITH sources AS (SELECT source_id FROM real_preview.source_preview_runs UNION SELECT source_id FROM real_preview.source_manifests), latest AS (SELECT sources.source_id,COALESCE((SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run WHERE run.source_id=sources.source_id ORDER BY run.created_at DESC,run.run_id DESC LIMIT 1),(SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest WHERE manifest.source_id=sources.source_id ORDER BY manifest.retrieved_at DESC,manifest.snapshot_sha256 DESC LIMIT 1)) AS snapshot_sha256 FROM sources) SELECT COALESCE(string_agg(source_id || ':' || snapshot_sha256, ',' ORDER BY source_id), 'no-snapshots') FROM latest WHERE ($1::text IS NULL OR source_id=$1)",
            &[&params.source_id],
        )
        .await
    {
        Ok(row) => row.get(0),
        Err(_) => return real_preview_unavailable(),
    };
    let cache_key = RealPreviewMvtTileCacheKey {
        contract_version: REAL_PREVIEW_MVT_CONTRACT_VERSION,
        snapshot_boundary,
        source_id: params.source_id.clone(),
        cluster_cutoff_half_steps: (params.cluster_cutoff.unwrap_or(7.5) * 2.0) as u8,
        z,
        x,
        y,
    };
    if let Some(bytes) = REAL_PREVIEW_MVT_TILE_CACHE.get(&cache_key) {
        return real_preview_tile_response(StatusCode::OK, bytes.to_vec());
    }

    // The radius scales with the current MVT zoom, but low-zoom membership is
    // computed from the complete deterministically ordered source set below.
    // There are no tile-local partitions, so a cluster cannot split at a seam.
    let grid_size = 40_075_016.685_578_49_f64 / f64::from(1_u32 << z)
        / REAL_PREVIEW_CLUSTER_RADIUS_DIVISOR;
    let cluster_cutoff = params.cluster_cutoff.unwrap_or(7.5);
    let cluster_zoom = f64::from(z) < cluster_cutoff;
    let sql = r#"
WITH
-- Calculate the buffered geographic envelope before touching candidate
-- coordinates. This is intentionally a raw lon/lat range predicate: it lets
-- the existing partial B-tree map indexes discard the rest of the preview
-- corpus before PostGIS transforms or grid aggregation occur.
tile AS (
  SELECT bounds,
         ST_Transform(bounds, 4326) AS geographic_bounds,
         ST_Transform(ST_Expand(bounds, $5::double precision), 4326) AS buffered_geographic_bounds,
         (ST_XMin(ST_Transform(bounds, 4326)) - $5::double precision * 180.0 / (pi() * 6378137.0)) AS min_longitude,
         (ST_XMax(ST_Transform(bounds, 4326)) + $5::double precision * 180.0 / (pi() * 6378137.0)) AS max_longitude
  FROM (SELECT ST_TileEnvelope($1::integer, $2::integer, $3::integer) AS bounds) world_tile
),
sources AS (
  SELECT source_id FROM real_preview.source_preview_runs
  UNION
  SELECT source_id FROM real_preview.source_manifests
),
latest AS (
  SELECT sources.source_id,
         COALESCE(
           (SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run
            WHERE run.source_id = sources.source_id
            ORDER BY run.created_at DESC, run.run_id DESC LIMIT 1),
           (SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest
            WHERE manifest.source_id = sources.source_id
            ORDER BY manifest.retrieved_at DESC, manifest.snapshot_sha256 DESC LIMIT 1)
         ) AS snapshot_sha256
  FROM sources
),
coordinate_candidates AS (
  -- Keep the two coordinate representations separate. COALESCE in a single
  -- predicate prevents PostgreSQL from using either of the purpose-built map
  -- indexes and used to transform/group nearly every candidate for each tile.
  SELECT c.candidate_id, c.source_id, c.location_class, c.coordinate_precision,
         NULL::text AS display_geometry_source, c.longitude AS longitude, c.latitude AS latitude
  FROM real_preview.candidates c CROSS JOIN tile
  WHERE c.default_map_scope = true
    AND c.display_geometry_source IS NULL
    AND c.location_class = 'numeric_source_coordinate'
    AND c.latitude BETWEEN -90 AND 90 AND c.longitude BETWEEN -180 AND 180
    AND (c.latitude <> 0 OR c.longitude <> 0)
    AND ($6::boolean OR (
      c.longitude BETWEEN GREATEST(tile.min_longitude, -180.0) AND LEAST(tile.max_longitude, 180.0)
      OR (tile.min_longitude < -180.0 AND c.longitude BETWEEN tile.min_longitude + 360.0 AND 180.0)
      OR (tile.max_longitude > 180.0 AND c.longitude BETWEEN -180.0 AND tile.max_longitude - 360.0)
    ))
    AND ($6::boolean OR c.latitude BETWEEN ST_YMin(tile.buffered_geographic_bounds) AND ST_YMax(tile.buffered_geographic_bounds))
    AND (c.source_id, c.snapshot_sha256) IN (SELECT source_id, snapshot_sha256 FROM latest)
    AND ($4::text IS NULL OR c.source_id = $4)
  UNION ALL
  SELECT c.candidate_id, c.source_id, c.location_class, c.coordinate_precision,
         c.display_geometry_source, c.display_longitude AS longitude, c.display_latitude AS latitude
  FROM real_preview.candidates c CROSS JOIN tile
  WHERE c.default_map_scope = true
    AND c.display_geometry_source IS NOT NULL
    AND c.display_latitude BETWEEN -90 AND 90 AND c.display_longitude BETWEEN -180 AND 180
    AND (c.display_latitude <> 0 OR c.display_longitude <> 0)
    AND ($6::boolean OR (
      c.display_longitude BETWEEN GREATEST(tile.min_longitude, -180.0) AND LEAST(tile.max_longitude, 180.0)
      OR (tile.min_longitude < -180.0 AND c.display_longitude BETWEEN tile.min_longitude + 360.0 AND 180.0)
      OR (tile.max_longitude > 180.0 AND c.display_longitude BETWEEN -180.0 AND tile.max_longitude - 360.0)
    ))
    AND ($6::boolean OR c.display_latitude BETWEEN ST_YMin(tile.buffered_geographic_bounds) AND ST_YMax(tile.buffered_geographic_bounds))
    AND (c.source_id, c.snapshot_sha256) IN (SELECT source_id, snapshot_sha256 FROM latest)
    AND ($4::text IS NULL OR c.source_id = $4)
),
placeable AS (
  SELECT candidate_id, source_id, location_class, coordinate_precision,
         display_geometry_source,
         ST_Transform(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), 3857) AS geom
  FROM coordinate_candidates
),
numeric AS (
  SELECT * FROM placeable WHERE display_geometry_source IS NULL
),
reference_points AS (
  SELECT md5('city-reference:' || ST_X(geom)::text || ':' || ST_Y(geom)::text) AS feature_key,
         count(*)::integer AS count,
         CASE WHEN bool_and(display_geometry_source LIKE '%approximate locality reference; not facility coordinates%')
              THEN 'locality_reference_coarse'::text
              ELSE 'city_reference_approximate'::text END AS precision,
         ST_Centroid(ST_Collect(geom)) AS geom
  FROM placeable
  WHERE display_geometry_source IS NOT NULL
  GROUP BY ST_X(geom), ST_Y(geom)
),
reference_features AS (
  SELECT feature_key, NULL::text AS parent_key, 'city_reference'::text AS kind,
         count, precision, 14::integer AS next_zoom, geom
  FROM reference_points
),
numeric_features AS (
  SELECT candidate_id::text AS feature_key,
         NULL::text AS parent_key,
         'source_coordinate'::text AS kind,
         1::integer AS count,
         CASE WHEN source_id = 'us.fsis' AND coordinate_precision = 'source-provided' THEN 'source_provided_unverified'
              WHEN coordinate_precision IN ('numeric','exact','source_numeric','source_coordinates','facility_coordinate') THEN 'source_numeric_pending_review'
              ELSE 'approximate_source_precision_unknown_pending_review' END AS precision,
         14::integer AS next_zoom,
         geom
  FROM numeric WHERE NOT $6::boolean
),
features AS (
  SELECT * FROM numeric_features
  UNION ALL
  SELECT * FROM reference_features
),
tile_features AS (
   SELECT feature_key, parent_key, kind, count, precision, next_zoom,
          -- A 512-unit MVT buffer duplicates edge symbols into neighbour tiles.
          -- It pairs with MapLibre's tile fade so a pan never exposes a blank seam.
          ST_AsMVTGeom(geom, tile.bounds, 4096, 512, true) AS geom
  FROM features CROSS JOIN tile
  WHERE geom && ST_Expand(tile.bounds, $5::double precision)
)
SELECT COALESCE(ST_AsMVT(tile_features, 'uec_preview', 4096, 'geom'), ''::bytea) FROM tile_features
"#;
    let row = if cluster_zoom {
        let hierarchy_key = RealPreviewHierarchyCacheKey {
            contract_version: REAL_PREVIEW_MVT_CONTRACT_VERSION,
            snapshot_boundary: cache_key.snapshot_boundary.clone(),
            source_id: params.source_id.clone(),
            cluster_cutoff_half_steps: cache_key.cluster_cutoff_half_steps,
            z,
        };
        let Some(features) = get_or_build_real_preview_cluster_hierarchy(
            &client,
            hierarchy_key,
            grid_size * 0.12,
        )
        .await
        else {
            return real_preview_unavailable();
        };
        let tile_features = real_preview_hierarchy_tile_features(features.as_ref(), z, x, y);
        let Ok(feature_payload) = serde_json::to_string(&tile_features) else {
            return real_preview_unavailable();
        };
        client
            .query_one(
                r#"
WITH tile AS (
  SELECT ST_TileEnvelope($1::integer,$2::integer,$3::integer) AS bounds
), features AS (
  SELECT feature_key,parent_key,kind,count,precision,next_zoom,
         ST_SetSRID(ST_MakePoint(x,y),3857) AS geom
  FROM jsonb_to_recordset($4::text::jsonb) AS f(
    feature_key text,parent_key text,kind text,count integer,precision text,
    next_zoom integer,x double precision,y double precision
  )
), tile_features AS (
  SELECT feature_key,parent_key,kind,count,precision,next_zoom,
         ST_AsMVTGeom(geom,tile.bounds,4096,512,true) AS geom
  FROM features CROSS JOIN tile
  WHERE geom && ST_Expand(tile.bounds,$5::double precision)
)
SELECT COALESCE(ST_AsMVT(tile_features,'uec_preview',4096,'geom'),''::bytea)
FROM tile_features
"#,
                &[&(i32::from(z)), &(x as i32), &(y as i32), &feature_payload, &grid_size],
            )
            .await
    } else {
        client
            .query_one(
                sql,
                &[
                    &(i32::from(z)),
                    &(x as i32),
                    &(y as i32),
                    &params.source_id,
                    &grid_size,
                    &cluster_zoom,
                ],
            )
            .await
    };
    let row = match row {
        Ok(row) => row,
        Err(_) => return real_preview_unavailable(),
    };
    let bytes = REAL_PREVIEW_MVT_TILE_CACHE.insert(cache_key, row.get::<_, Vec<u8>>(0));
    real_preview_tile_response(StatusCode::OK, bytes.to_vec())
}

/// Returns the bounded current-snapshot map projection in one response rather
/// than requiring the browser to traverse every private candidate page. The
/// projection is intentionally an allowlist: key, kind, precision, source,
/// coordinates, and represented weight only.
pub async fn get_real_preview_map_feed_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<RealPreviewMapFeedParams>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    if !valid_real_preview_tile_source(params.source_id.as_deref()) {
        return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_map_feed",
            "map feed source filter is invalid",
        );
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let snapshot_boundary: String = match client.query_one(
        REAL_PREVIEW_SNAPSHOT_BOUNDARY_SQL,
        &[],
    ).await {
        Ok(row) => row.get(0),
        Err(_) => return real_preview_unavailable(),
    };
    let snapshot_id = format!("{:x}", Sha256::digest(snapshot_boundary.as_bytes()));

    // Keep one row per numeric coordinate and group coarse references by both
    // the stable geometry key and source_id. Fetch one beyond the bound so the
    // endpoint can fail closed instead of silently dropping represented rows.
    let rows = match client.query(
        r#"
WITH sources AS (
  SELECT source_id FROM real_preview.source_preview_runs
  UNION
  SELECT source_id FROM real_preview.source_manifests
), latest AS (
  SELECT sources.source_id,
         COALESCE(
           (SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run
            WHERE run.source_id=sources.source_id
            ORDER BY run.created_at DESC,run.run_id DESC LIMIT 1),
           (SELECT manifest.snapshot_sha256 FROM real_preview.source_manifests manifest
            WHERE manifest.source_id=sources.source_id
            ORDER BY manifest.retrieved_at DESC,manifest.snapshot_sha256 DESC LIMIT 1)
         ) AS snapshot_sha256
  FROM sources
), current_map AS (
  SELECT candidate.candidate_id, candidate.source_id,
         candidate.location_class, candidate.coordinate_precision,
         candidate.display_geometry_source,
         COALESCE((SELECT s.display_category
           FROM real_preview.candidate_taxonomy_assignment_sets s
           WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
           ORDER BY s.created_at DESC,s.assignment_set_id DESC LIMIT 1),
           CASE WHEN candidate.category=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified']::text[])
             THEN candidate.category ELSE 'unclassified' END) AS category_key,
         COALESCE((SELECT array_agg(DISTINCT a.primary_key ORDER BY a.primary_key)
           FROM real_preview.candidate_taxonomy_assignment_sets s
           JOIN real_preview.candidate_taxonomy_assignments a USING(assignment_set_id)
           WHERE s.candidate_id=candidate.candidate_id AND s.taxonomy_version='uec-taxonomy-v1'
             AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer
               WHERE newer.candidate_id=s.candidate_id AND newer.taxonomy_version=s.taxonomy_version
                 AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))),
           CASE WHEN candidate.category=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified']::text[])
             THEN ARRAY[candidate.category] ELSE ARRAY['unclassified']::text[] END) AS category_keys,
         CASE WHEN candidate.display_geometry_source IS NULL THEN candidate.longitude
              ELSE candidate.display_longitude END AS longitude,
         CASE WHEN candidate.display_geometry_source IS NULL THEN candidate.latitude
              ELSE candidate.display_latitude END AS latitude
  FROM real_preview.candidates candidate
  JOIN real_preview.source_manifests manifest
    ON manifest.source_id=candidate.source_id
   AND manifest.snapshot_sha256=candidate.snapshot_sha256
  WHERE candidate.default_map_scope=true
    AND (candidate.source_id,candidate.snapshot_sha256) IN
        (SELECT source_id,snapshot_sha256 FROM latest)
    AND ($1::text IS NULL OR candidate.source_id=$1)
    AND ((candidate.display_geometry_source IS NULL
          AND candidate.location_class='numeric_source_coordinate'
          AND candidate.latitude BETWEEN -90 AND 90
          AND candidate.longitude BETWEEN -180 AND 180
          AND (candidate.latitude<>0 OR candidate.longitude<>0))
      OR (candidate.display_geometry_source IS NOT NULL
          AND candidate.display_latitude BETWEEN -90 AND 90
          AND candidate.display_longitude BETWEEN -180 AND 180
          AND (candidate.display_latitude<>0 OR candidate.display_longitude<>0)))
), projected AS (
  SELECT candidate_id::text AS feature_key,
         'source_coordinate'::text AS kind,
         CASE WHEN source_id = 'us.fsis' AND coordinate_precision = 'source-provided' THEN 'source_provided_unverified'
              WHEN coordinate_precision IN ('numeric','exact','source_numeric','source_coordinates','facility_coordinate') THEN 'source_numeric_pending_review'
              ELSE 'approximate_source_precision_unknown_pending_review' END AS precision,
         source_id, latitude, longitude, 1::bigint AS weight,
         category_key, category_keys
  FROM current_map WHERE display_geometry_source IS NULL OR location_class='numeric_source_coordinate'
  UNION ALL
  SELECT md5(kind || ':' || ST_X(geom)::text || ':' || ST_Y(geom)::text) AS feature_key,
         kind,
         precision,
         source_id,
         ST_Y(ST_Transform(geom,4326)) AS latitude,
         ST_X(ST_Transform(geom,4326)) AS longitude,
         count(*)::bigint AS weight,
         'unclassified'::text AS category_key,
         ARRAY['unclassified']::text[] AS category_keys
  FROM (
    SELECT source_id,
           CASE WHEN display_geometry_source LIKE 'Geoapify; high rank confidence heuristic and normalized source-address%'
                  OR display_geometry_source LIKE 'Geoapify; rank confidence >= 0.90 heuristic and normalized source-address%'
                THEN 'provider_address_point_private'
                WHEN display_geometry_source LIKE 'Geoapify;%' THEN 'provider_locality_approximate'
                ELSE 'city_reference' END AS kind,
           CASE WHEN display_geometry_source LIKE 'Geoapify; high rank confidence heuristic and normalized source-address%'
                  OR display_geometry_source LIKE 'Geoapify; rank confidence >= 0.90 heuristic and normalized source-address%'
                THEN 'provider_address_point_high_confidence'
                WHEN display_geometry_source LIKE 'Geoapify;%' THEN 'provider_locality_approximate'
                ELSE 'city_reference_approximate' END AS precision,
           ST_Transform(ST_SetSRID(ST_MakePoint(longitude,latitude),4326),3857) AS geom
    FROM current_map WHERE display_geometry_source IS NOT NULL AND location_class<>'numeric_source_coordinate'
  ) reference_geometries
  GROUP BY source_id, kind, precision, geom
)
SELECT feature_key,kind,precision,source_id,latitude,longitude,weight,category_key,category_keys
FROM projected
ORDER BY source_id,kind,feature_key
LIMIT $2
"#,
        &[&params.source_id, &(REAL_PREVIEW_MAP_FEED_MAX_FEATURES + 1)],
    ).await {
        Ok(rows) => rows,
        Err(_) => return real_preview_unavailable(),
    };
    if rows.len() as i64 > REAL_PREVIEW_MAP_FEED_MAX_FEATURES {
        return real_preview_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "map_feed_too_large",
            "map feed exceeds the bounded feature limit",
        );
    }
    let data: Vec<Value> = rows.iter().map(|row| json!({
        "key": row.get::<_, String>(0),
        "kind": row.get::<_, String>(1),
        "precision": row.get::<_, String>(2),
        "source_id": row.get::<_, String>(3),
        "latitude": row.get::<_, f64>(4),
        "longitude": row.get::<_, f64>(5),
        "weight": row.get::<_, i64>(6),
        "category_key": row.get::<_, String>(7),
        "category_keys": row.get::<_, Vec<String>>(8),
    })).collect();
    let total_weight: i64 = rows.iter().map(|row| row.get::<_, i64>(6)).sum();
    let mut source_weights = std::collections::BTreeMap::<String, i64>::new();
    for row in &rows {
        *source_weights.entry(row.get::<_, String>(3)).or_default() += row.get::<_, i64>(6);
    }
    let mut response = real_preview_response(StatusCode::OK, json!({
        "api_version":"real-preview-v1",
        "data":data,
        "meta":{
            "bounded":true,
            "private_preview":true,
            "scope":"default_map_scope",
            "zoom_max":14,
            "feature_limit":REAL_PREVIEW_MAP_FEED_MAX_FEATURES,
            "snapshot_id":snapshot_id,
            "total_weight":total_weight,
            "source_weights":source_weights
        }
    }));
    response.headers_mut().insert(
        axum::http::header::VARY,
        HeaderValue::from_static("accept-encoding"),
    );
    response
}

/// Pages the real candidates represented by one administrative reference MVT
/// feature.  This is intentionally separate from the tile projection: a tile
/// has only an opaque key/count/geometry, while this authenticated endpoint
/// returns the normal private-preview candidate envelope when the user asks to
/// inspect that reference.
pub async fn get_real_preview_reference_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(reference_key): Path<String>,
    Query(params): Query<RealPreviewReferenceParams>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let limit = params.limit.unwrap_or(100);
    if !valid_real_preview_reference_key(&reference_key)
        || !(1..=200).contains(&limit)
        || !valid_real_preview_tile_source(params.source_id.as_deref())
    {
        return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_map_reference",
            "reference key, page, or source filter is invalid",
        );
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let query_limit = limit + 1;
    // Keep this in parity with the `projected` reference branch of
    // get_real_preview_map_feed_handler: provider address/locality groups use
    // their provider kind in the feature key, while other references retain
    // the historical city-reference key.
    let rows = match client.query(
        &real_preview_reference_lookup_sql(),
        &[&reference_key, &params.cursor, &query_limit, &params.source_id],
    ).await {
        Ok(rows) => rows,
        Err(_) => return real_preview_unavailable(),
    };
    let has_next = rows.len() as i64 > limit;
    let data: Vec<Value> = rows.iter().take(limit as usize).map(|row| real_preview_candidate(row, false)).collect();
    let next = has_next.then(|| rows[(limit - 1) as usize].get::<_, uuid::Uuid>("candidate_id"));
    real_preview_response(
        StatusCode::OK,
        json!({"api_version":"real-preview-v1","data":data,"meta":{"bounded":true,"next_cursor":next,"private_preview":true,"reference_key":reference_key}}),
    )
}

fn real_preview_reference_key_sql() -> &'static str {
    r#"md5((CASE
        WHEN candidate.display_geometry_source LIKE 'Geoapify; high rank confidence heuristic and normalized source-address%'
          OR candidate.display_geometry_source LIKE 'Geoapify; rank confidence >= 0.90 heuristic and normalized source-address%'
          THEN 'provider_address_point_private'
        WHEN candidate.display_geometry_source LIKE 'Geoapify;%'
          THEN 'provider_locality_approximate'
        ELSE 'city_reference'
      END) || ':' ||
      ST_X(ST_Transform(ST_SetSRID(ST_MakePoint(candidate.display_longitude,candidate.display_latitude),4326),3857))::text || ':' ||
      ST_Y(ST_Transform(ST_SetSRID(ST_MakePoint(candidate.display_longitude,candidate.display_latitude),4326),3857))::text)"#
}

fn real_preview_reference_lookup_sql() -> String {
    format!(r#"WITH sources AS (
  SELECT source_id FROM real_preview.source_preview_runs
  UNION SELECT source_id FROM real_preview.source_manifests
), latest AS (
  SELECT sources.source_id,
         COALESCE(
           (SELECT run.snapshot_sha256 FROM real_preview.source_preview_runs run
            WHERE run.source_id=sources.source_id ORDER BY run.created_at DESC,run.run_id DESC LIMIT 1),
           (SELECT source_manifest.snapshot_sha256 FROM real_preview.source_manifests source_manifest
            WHERE source_manifest.source_id=sources.source_id
            ORDER BY source_manifest.retrieved_at DESC,source_manifest.snapshot_sha256 DESC LIMIT 1)
         ) AS snapshot_sha256
  FROM sources
)
SELECT candidate.*,manifest.source_url,manifest.retrieved_at {}
FROM real_preview.candidates candidate
JOIN real_preview.source_manifests manifest
  ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id
WHERE candidate.default_map_scope=true
  AND candidate.display_geometry_source IS NOT NULL
  AND candidate.location_class <> 'numeric_source_coordinate'
  AND candidate.display_latitude BETWEEN -90 AND 90
  AND candidate.display_longitude BETWEEN -180 AND 180
  AND (candidate.display_latitude<>0 OR candidate.display_longitude<>0)
  AND ({}=$1 OR md5('city-reference:' ||
       ST_X(ST_Transform(ST_SetSRID(ST_MakePoint(candidate.display_longitude,candidate.display_latitude),4326),3857))::text || ':' ||
       ST_Y(ST_Transform(ST_SetSRID(ST_MakePoint(candidate.display_longitude,candidate.display_latitude),4326),3857))::text)=$1)
  AND (candidate.source_id,candidate.snapshot_sha256) IN (SELECT source_id,snapshot_sha256 FROM latest)
  AND ($2::uuid IS NULL OR candidate.candidate_id>$2)
  AND ($4::text IS NULL OR candidate.source_id=$4)
ORDER BY candidate.candidate_id LIMIT $3"#,
        REAL_PREVIEW_TAXONOMY_SELECT_SQL,
        real_preview_reference_key_sql())
}

pub async fn get_real_preview_list_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<RealPreviewPageParams>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let limit = params.limit.unwrap_or(100);
    if !(1..=200).contains(&limit) {
        return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_limit",
            "limit must be between 1 and 200",
        );
    }
    let category_keys = match parse_real_preview_taxonomy_categories(params.category_keys.as_deref()) {
        Ok(keys) => keys,
        Err(()) => return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_category_keys",
            "category_keys contains an unsupported taxonomy category",
        ),
    };
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let cursor = params.cursor;
    let query = params
        .q
        .unwrap_or_default()
        .trim()
        .chars()
        .take(100)
        .collect::<String>();
    let query_limit = limit + 1;
    let rows = match client.query(
        &format!("SELECT candidate.*,manifest.source_url,manifest.retrieved_at {} FROM real_preview.candidates candidate JOIN real_preview.source_manifests manifest ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id WHERE {} AND ($1::uuid IS NULL OR candidate.candidate_id > $1) AND ($2='' OR COALESCE(candidate.display_name,'') ILIKE '%' || $2 || '%' OR COALESCE(candidate.activity_label,'') ILIKE '%' || $2 || '%' OR COALESCE(candidate.activity_source,'') ILIKE '%' || $2 || '%' OR COALESCE(candidate.source_name,'') ILIKE '%' || $2 || '%' OR candidate.source_id ILIKE '%' || $2 || '%' OR COALESCE(candidate.city,'') ILIKE '%' || $2 || '%' OR COALESCE(candidate.postal_code,'') ILIKE '%' || $2 || '%' OR EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets ts JOIN real_preview.candidate_taxonomy_assignments ta USING (assignment_set_id) WHERE ts.candidate_id=candidate.candidate_id AND ts.taxonomy_version='uec-taxonomy-v1' AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer WHERE newer.candidate_id=ts.candidate_id AND newer.taxonomy_version=ts.taxonomy_version AND (newer.created_at,newer.assignment_set_id)>(ts.created_at,ts.assignment_set_id)) AND (COALESCE(ta.leaf_label,'') ILIKE '%' || $2 || '%' OR COALESCE(ta.source_label,'') ILIKE '%' || $2 || '%' OR COALESCE(ta.source_code,'') ILIKE '%' || $2 || '%')) ) AND ($4::text IS NULL OR candidate.source_id=$4) AND ($5::bool IS NULL OR candidate.default_map_scope=$5) AND ($6::text[] IS NULL OR EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets ts JOIN real_preview.candidate_taxonomy_assignments ta USING (assignment_set_id) WHERE ts.candidate_id=candidate.candidate_id AND ts.taxonomy_version='uec-taxonomy-v1' AND NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets newer WHERE newer.candidate_id=ts.candidate_id AND newer.taxonomy_version=ts.taxonomy_version AND (newer.created_at,newer.assignment_set_id)>(ts.created_at,ts.assignment_set_id)) AND ta.primary_key=ANY($6)) OR (NOT EXISTS (SELECT 1 FROM real_preview.candidate_taxonomy_assignment_sets ts WHERE ts.candidate_id=candidate.candidate_id AND ts.taxonomy_version='uec-taxonomy-v1') AND (candidate.category=ANY($6) OR (candidate.category IS NULL AND 'unclassified'=ANY($6))))) ORDER BY candidate.candidate_id LIMIT $3", REAL_PREVIEW_TAXONOMY_SELECT_SQL, REAL_PREVIEW_LATEST_SNAPSHOT),
        &[&cursor, &query, &query_limit, &params.source_id, &params.default_map_scope, &category_keys],
    ).await { Ok(rows) => rows, Err(_) => return real_preview_unavailable() };
    let has_next = rows.len() as i64 > limit;
    let data: Vec<Value> = rows.iter().take(limit as usize).map(|row| real_preview_candidate(row, false)).collect();
    let next = has_next.then(|| rows[(limit - 1) as usize].get::<_, uuid::Uuid>("candidate_id"));
    real_preview_response(
        StatusCode::OK,
        json!({"api_version":"real-preview-v1","data":data,"meta":{"bounded":true,"next_cursor":next,"private_preview":true}}),
    )
}

pub async fn get_real_preview_viewport_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<RealPreviewViewportParams>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let limit = params.limit.unwrap_or(300);
    if !(1..=500).contains(&limit)
        || ![params.west, params.south, params.east, params.north]
            .iter()
            .all(|v| v.is_finite())
        || params.west < -180.0
        || params.east > 180.0
        || params.south < -90.0
        || params.north > 90.0
        || params.west >= params.east
        || params.south >= params.north
    {
        return real_preview_error(
            StatusCode::BAD_REQUEST,
            "invalid_viewport",
            "viewport bounds or limit are invalid",
        );
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let query_limit = limit + 1;
    let rows = match client.query(
        &format!("SELECT candidate.*,manifest.source_url,manifest.retrieved_at {} FROM real_preview.candidates candidate JOIN real_preview.source_manifests manifest ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id WHERE candidate.default_map_scope=true AND (((candidate.location_class='numeric_source_coordinate' AND candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0)) OR (candidate.display_geometry_source IS NOT NULL AND candidate.display_latitude BETWEEN -90 AND 90 AND candidate.display_longitude BETWEEN -180 AND 180)) AND COALESCE(candidate.display_longitude,candidate.longitude) BETWEEN $1 AND $3 AND COALESCE(candidate.display_latitude,candidate.latitude) BETWEEN $2 AND $4) AND {} AND ($5::uuid IS NULL OR candidate.candidate_id > $5) AND ($7::text IS NULL OR candidate.source_id=$7) ORDER BY candidate.candidate_id LIMIT $6", REAL_PREVIEW_TAXONOMY_SELECT_SQL, REAL_PREVIEW_LATEST_SNAPSHOT),
        &[&params.west,&params.south,&params.east,&params.north,&params.cursor,&query_limit,&params.source_id],
    ).await { Ok(rows) => rows, Err(_) => return real_preview_unavailable() };
    let has_next = rows.len() as i64 > limit;
    let data: Vec<Value> = rows.iter().take(limit as usize).map(|row| real_preview_candidate(row, false)).collect();
    let next = has_next.then(|| rows[(limit - 1) as usize].get::<_, uuid::Uuid>("candidate_id"));
    real_preview_response(
        StatusCode::OK,
        json!({"api_version":"real-preview-v1","data":data,"meta":{"bounded":true,"next_cursor":next,"private_preview":true}}),
    )
}

pub async fn get_real_preview_detail_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<uuid::Uuid>,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let row = match client.query_opt(&format!("SELECT candidate.*,manifest.source_url,manifest.retrieved_at {} FROM real_preview.candidates candidate JOIN real_preview.source_manifests manifest ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id WHERE candidate.candidate_id=$1 AND {}", REAL_PREVIEW_TAXONOMY_SELECT_SQL, REAL_PREVIEW_LATEST_SNAPSHOT), &[&id]).await { Ok(row) => row, Err(_) => return real_preview_unavailable() };
    match row {
        Some(row) => real_preview_response(
            StatusCode::OK,
            json!({"api_version":"real-preview-v1","data":real_preview_candidate(&row, true)}),
        ),
        None => real_preview_error(
            StatusCode::NOT_FOUND,
            "candidate_not_found",
            "candidate unavailable",
        ),
    }
}

pub async fn get_real_preview_facets_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let rows = match client.query(&format!("SELECT candidate.source_id,CASE WHEN candidate.location_class='numeric_source_coordinate' AND NOT (candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0)) THEN CASE WHEN NULLIF(BTRIM(candidate.city),'') IS NOT NULL OR NULLIF(BTRIM(candidate.postal_code),'') IS NOT NULL THEN 'city_postal' ELSE 'unmapped_private_observation' END ELSE candidate.location_class END AS safe_location_class,candidate.default_map_scope,count(*)::bigint FROM real_preview.candidates candidate JOIN real_preview.source_manifests manifest ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id WHERE {} GROUP BY candidate.source_id,safe_location_class,candidate.default_map_scope ORDER BY candidate.source_id,safe_location_class,candidate.default_map_scope", REAL_PREVIEW_LATEST_SNAPSHOT), &[]).await { Ok(rows) => rows, Err(_) => return real_preview_unavailable() };
    let data: Vec<Value> = rows.iter().map(|row| json!({"source_id":row.get::<_,String>(0),"location_class":row.get::<_,String>(1),"default_map_scope":row.get::<_,bool>(2),"count":row.get::<_,i64>(3)})).collect();
    real_preview_response(
        StatusCode::OK,
        json!({"api_version":"real-preview-v1","data":data,"meta":{"private_preview":true}}),
    )
}

pub async fn get_real_preview_counts_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> Response<axum::body::Body> {
    if let Err(response) = real_preview_authorized(&state, &headers) {
        return response;
    }
    let Some(pool) = state.database else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let snapshot_boundary: String = match client.query_one(
        REAL_PREVIEW_SNAPSHOT_BOUNDARY_SQL,
        &[],
    ).await {
        Ok(row) => row.get(0),
        Err(_) => return real_preview_unavailable(),
    };
    let snapshot_id = format!("{:x}", Sha256::digest(snapshot_boundary.as_bytes()));
    let runtime_rows = match client.query("SELECT DISTINCT ON (source_id) source_id,run_id FROM real_preview.source_preview_runs ORDER BY source_id,created_at DESC,run_id DESC", &[]).await { Ok(rows) => rows, Err(_) => return real_preview_unavailable() };
    let runtime_ledger = json!(runtime_rows.iter().map(|row| json!({"source_id":row.get::<_,String>(0),"run_id":row.get::<_,String>(1)})).collect::<Vec<_>>());
    let counts = match client.query_one(&format!("SELECT count(*)::bigint,count(*) FILTER (WHERE candidate.location_class='numeric_source_coordinate' AND candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0))::bigint,count(*) FILTER (WHERE candidate.location_class='city_postal' OR (candidate.location_class='numeric_source_coordinate' AND NOT (candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0)) AND (NULLIF(BTRIM(candidate.city),'') IS NOT NULL OR NULLIF(BTRIM(candidate.postal_code),'') IS NOT NULL)))::bigint,count(*) FILTER (WHERE candidate.location_class='unmapped_private_observation' OR (candidate.location_class='numeric_source_coordinate' AND NOT (candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0)) AND NULLIF(BTRIM(candidate.city),'') IS NULL AND NULLIF(BTRIM(candidate.postal_code),'') IS NULL))::bigint,count(*) FILTER (WHERE candidate.default_map_scope)::bigint,count(*) FILTER (WHERE NOT candidate.default_map_scope)::bigint,count(*) FILTER (WHERE candidate.default_map_scope AND ((candidate.location_class='numeric_source_coordinate' AND candidate.latitude BETWEEN -90 AND 90 AND candidate.longitude BETWEEN -180 AND 180 AND (candidate.latitude<>0 OR candidate.longitude<>0)) OR candidate.display_latitude IS NOT NULL))::bigint,count(*) FILTER (WHERE candidate.default_map_scope AND candidate.location_class='city_postal' AND candidate.display_latitude IS NOT NULL)::bigint FROM real_preview.candidates candidate JOIN real_preview.source_manifests manifest ON manifest.snapshot_sha256=candidate.snapshot_sha256 AND manifest.source_id=candidate.source_id WHERE {}", REAL_PREVIEW_LATEST_SNAPSHOT), &[]).await { Ok(row) => row, Err(_) => return real_preview_unavailable() };
    real_preview_response(
        StatusCode::OK,
        json!({"api_version":"real-preview-v1","data":{"facility_candidate_count":counts.get::<_,i64>(0),"api_listable_count":counts.get::<_,i64>(0),"numeric_coordinate_count":counts.get::<_,i64>(1),"city_postal_count":counts.get::<_,i64>(2),"unmapped_candidate_count":counts.get::<_,i64>(3),"default_map_scope_candidate_count":counts.get::<_,i64>(4),"out_of_default_map_scope_candidate_count":counts.get::<_,i64>(5),"map_visible_count":counts.get::<_,i64>(6),"coarse_placeable_count":counts.get::<_,i64>(7)},"meta":{"private_preview":true,"snapshot_id":snapshot_id,"runtime_ledger":runtime_ledger}}),
    )
}

const DEV_PREVIEW_TOKEN_HEADER: &str = "x-uec-dev-preview-token";

fn test_release_auth(headers: &HeaderMap, state: &ApiState) -> bool {
    let (Some(release_id), Some(expected)) =
        (&state.dev_test_release_id, &state.dev_test_release_token)
    else {
        return false;
    };
    preview_request_is_local(headers)
        && headers
            .get(DEV_PREVIEW_TOKEN_HEADER)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| constant_time_token_matches(expected, v))
        && !release_id.is_empty()
}

fn test_release_meta(
    release_id: &str,
    profile: &str,
    test_only: bool,
    candidate_only: bool,
) -> serde_json::Value {
    let (environment, coverage_scope, count_semantics, preview_label) = if test_only {
        (
            "test-only",
            "test_release_public_shaped_rows",
            "Rows are disposable candidate facilities, not project-approved or published counts.",
            "Disposable test release",
        )
    } else {
        (
            "private-candidate-preview",
            "candidate_release_private_preview",
            "Rows are a private corrected candidate projection, not project-approved or published counts.",
            "Private candidate preview",
        )
    };
    json!({"api_version":"dev-test-v1","environment":environment,"test_only":test_only,"candidate_only":candidate_only,"private_preview":true,"release_status":"candidate","release_id":release_id,"profile":profile,"coverage_scope":coverage_scope,"count_semantics":count_semantics,"preview_label":preview_label})
}

async fn test_release_flags(
    client: &tokio_postgres::Client,
    release_id: &str,
) -> Option<(bool, bool)> {
    let row = client
        .query_opt(
            "SELECT test_only, COALESCE(summary->>'candidate_only'='true',false) FROM uec.releases WHERE release_id=$1 AND status='candidate' AND (test_only=true OR summary->>'candidate_only'='true')",
            &[&release_id],
        )
        .await
        .ok()??;
    Some((row.get(0), row.get(1)))
}

fn csv_safe_value(value: String) -> String {
    if value.starts_with(['=', '+', '-', '@']) {
        format!("'{}", value)
    } else {
        value
    }
}

const TEST_RELEASE_TAXONOMY_KEYS: &[&str] = &[
    "animal_keeping_and_production",
    "slaughter",
    "processing_and_preparation",
    "research_and_animal_use",
    "other_regulated_premises",
    "unclassified",
];

fn test_release_category_keys(category: &str, normalized: &str) -> Vec<String> {
    let mut keys = vec![if TEST_RELEASE_TAXONOMY_KEYS.contains(&category) {
        category.to_owned()
    } else {
        "unclassified".into()
    }];
    let Ok(Value::Object(source)) = serde_json::from_str::<Value>(normalized) else {
        return keys;
    };
    let values = source
        .get("activity_categories")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    for value in values.filter_map(Value::as_str) {
        let key = match value {
            "processing" => "processing_and_preparation",
            value if TEST_RELEASE_TAXONOMY_KEYS.contains(&value) => value,
            _ => continue,
        };
        if !keys.iter().any(|existing| existing == key) {
            keys.push(key.to_owned());
        }
    }
    keys.sort();
    keys
}

fn test_release_percent_encode(value: &str) -> String {
    value
        .bytes()
        .flat_map(|byte| {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
                vec![(byte as char).to_string()]
            } else {
                vec![format!("%{byte:02X}")]
            }
        })
        .collect()
}

fn test_release_activity_keys(source_id: &str, codes: &str) -> Vec<String> {
    let Ok(Value::Array(codes)) = serde_json::from_str::<Value>(codes) else {
        return vec![];
    };
    let mut result = codes
        .iter()
        .filter_map(Value::as_str)
        .filter(|code| {
            !code.trim().is_empty() && code.len() <= 160 && !code.chars().any(char::is_control)
        })
        .map(|code| format!("{source_id}:{}", test_release_percent_encode(code)))
        .collect::<Vec<_>>();
    result.sort();
    result.dedup();
    result
}

/// Candidate selectors are deliberately stricter than their public-V2
/// counterparts: each comma-separated value is a canonical key, not a free
/// text fragment.  This keeps list, facet, and client-side map filtering on
/// the same key space.
fn test_release_filter_error(params: &DevTestReleaseLocationParams) -> Option<&'static str> {
    let valid_csv = |value: &str, valid: &dyn Fn(&str) -> bool| {
        !value.is_empty() && value.len() <= 500 && value.split(',').all(valid)
    };
    if params.q.as_deref().is_some_and(|value| value.trim().is_empty() || value.len() > 120) {
        return Some("q must be non-empty and at most 120 characters");
    }
    if params.country_code.as_deref().is_some_and(|value| !valid_csv(value, &|part| part.len() == 2 && part.bytes().all(|byte| byte.is_ascii_uppercase()))) {
        return Some("country_code is invalid");
    }
    if params.category.as_deref().is_some_and(|value| !valid_csv(value, &|part| TEST_RELEASE_TAXONOMY_KEYS.contains(&part))) {
        return Some("category is invalid");
    }
    if params.source_id.as_deref().is_some_and(|value| !valid_csv(value, &|part| !part.is_empty() && part.len() <= 120 && part.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'.' | b'_' | b'-')))) {
        return Some("source_id is invalid");
    }
    if params.activity.as_deref().is_some_and(|value| !valid_csv(value, &test_release_activity_key_is_canonical)) {
        return Some("activity is invalid");
    }
    None
}

fn test_release_activity_key_is_canonical(value: &str) -> bool {
    let Some((source_id, encoded)) = value.split_once(':') else { return false; };
    if source_id.is_empty() || source_id.len() > 120 || !source_id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'.' | b'_' | b'-')) || encoded.is_empty() || encoded.len() > 480 {
        return false;
    }
    let bytes = encoded.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => index += 1,
            b'%' if index + 2 < bytes.len() && bytes[index + 1].is_ascii_hexdigit() && bytes[index + 2].is_ascii_hexdigit() && !bytes[index + 1].is_ascii_lowercase() && !bytes[index + 2].is_ascii_lowercase() => index += 3,
            _ => return false,
        }
    }
    true
}

fn test_release_display_geometry(
    source_id: &str,
    country_code: &str,
    normalized: &str,
    source_latitude: Option<f64>,
    source_longitude: Option<f64>,
    coordinate_precision: Option<&str>,
    coordinate_review_status: Option<&str>,
    city_latitude: Option<f64>,
    city_longitude: Option<f64>,
) -> Value {
    let valid = |latitude: Option<f64>, longitude: Option<f64>| {
        latitude.zip(longitude).filter(|(lat, lon)| {
            lat.is_finite() && lon.is_finite() && (-90.0..=90.0).contains(lat)
                && (-180.0..=180.0).contains(lon) && (*lat != 0.0 || *lon != 0.0)
        })
    };
    let unmapped = || json!({"display_precision":"unmapped","latitude":Value::Null,"longitude":Value::Null,"geometry_provenance":{"kind":"unmapped"},"coordinate_method":Value::Null,"source_location_role":Value::Null});
    if coordinate_review_status != Some("country-coordinate-mismatch") {
        // Mailing-locality evidence belongs to APHIS registrations, whose
        // registry source is `us.aphis`. It is preferred to a derived source
        // coordinate so its deliberately coarse role is never mislabeled.
        if source_id == "us.aphis" {
            let parsed = serde_json::from_str::<Value>(normalized).ok();
            let location = parsed.as_ref().and_then(|value| value.get("display_location"));
            let number = |keys: &[&str]| keys.iter().find_map(|key| location.and_then(|value| value.get(*key)).and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok())));
            let text = |key: &str| location.and_then(|value| value.get(key)).and_then(Value::as_str);
            let same_country = text("country_code").map(|value| value.eq_ignore_ascii_case(country_code)).unwrap_or(true);
            if same_country && text("method") == Some("geoapify_forward") && text("precision") == Some("provider_locality_approximate") && text("provider_status") == Some("accepted") && text("evidence_kind") == Some("provider_derived") {
                if let Some((latitude, longitude)) = valid(number(&["lat", "latitude"]), number(&["long", "longitude", "lon"])) {
                    return json!({"display_precision":"provider_locality_approximate","latitude":latitude,"longitude":longitude,"geometry_provenance":{"kind":"provider_locality","method":"geoapify_forward","precision":"provider_locality_approximate","provider":"geoapify","provider_status":"accepted","evidence_kind":"provider_derived","evidence_id":text("evidence_id"),"queried_at":text("queried_at").or_else(|| text("provider_queried_at")),"review_status":text("review_status").or_else(|| text("coordinate_review_status")),"source_location_role":"aphis_mailing_locality"},"coordinate_method":"geoapify_forward","source_location_role":"aphis_mailing_locality"});
                }
            }
        }
        if let Some((latitude, longitude)) = valid(source_latitude, source_longitude) {
            let precision = coordinate_precision.unwrap_or("source_reported");
            return json!({"display_precision":precision,"latitude":latitude,"longitude":longitude,"geometry_provenance":{"kind":"source_coordinate","method":"source_coordinate","precision":precision},"coordinate_method":"source_coordinate","source_location_role":Value::Null});
        }
        if let Some((latitude, longitude)) = valid(city_latitude, city_longitude) {
            return json!({"display_precision":"locality_reference_coarse","latitude":latitude,"longitude":longitude,"geometry_provenance":{"kind":"city_reference","method":"city_reference","precision":"locality_reference_coarse"},"coordinate_method":"city_reference","source_location_role":Value::Null});
        }
    }
    unmapped()
}

/// Derive only the verified FSIS MPI codebook ranges from an already-safe
/// detail object.  Both candidate and public detail call this after their
/// respective release projections have applied their allowlists.
fn fsis_source_volume_ranges(source_id: &str, detail: &Value) -> Vec<Value> {
    if source_id != "us.fsis" {
        return vec![];
    }
    let Value::Object(source) = detail else {
        return vec![];
    };
    let Some(Value::Array(categories)) = source.get("source_volume_categories") else {
        return vec![];
    };
    categories.iter().filter_map(Value::as_object).filter_map(|category| {
        let ordinal = category.get("code")?.as_str()?;
        let canonical_ordinal = ordinal.strip_suffix(".0").unwrap_or(ordinal);
        let provenance = category.get("provenance")?.as_str()?;
        let (lower, upper, period, unit) = match (provenance, canonical_ordinal) {
            ("processing_volume_category", "1") => (None, Some(10_000), "month", "pounds"),
            ("processing_volume_category", "2") => (Some(10_000), Some(100_000), "month", "pounds"),
            ("processing_volume_category", "3") => (Some(100_000), Some(1_000_000), "month", "pounds"),
            ("processing_volume_category", "4") => (Some(1_000_000), Some(10_000_000), "month", "pounds"),
            ("processing_volume_category", "5") => (Some(10_000_000), None, "month", "pounds"),
            ("slaughter_volume_category", "1") => (None, Some(1_000), "trailing_360_days", "head"),
            ("slaughter_volume_category", "2") => (Some(1_000), Some(10_000), "trailing_360_days", "head"),
            ("slaughter_volume_category", "3") => (Some(10_000), Some(100_000), "trailing_360_days", "head"),
            ("slaughter_volume_category", "4") => (Some(100_000), Some(10_000_000), "trailing_360_days", "head"),
            ("slaughter_volume_category", "5") => (Some(10_000_000), None, "trailing_360_days", "head"),
            _ => return None,
        };
        Some(json!({"ordinal_code":ordinal,"lower":lower,"upper":upper,
          "bounds": if lower.is_none() { "exclusive_upper" } else if upper.is_none() { "inclusive_lower_unbounded" } else { "inclusive_lower_exclusive_upper" },
          "unit":unit,"period":period,"method_version":"fsis-mpi-volume-codebook-2026-03-24-v1",
          "source_codebook_url":"https://www.govinfo.gov/content/pkg/FR-2026-03-24/pdf/FR-2026-03-24.pdf",
          "verification_state":"source_codebook_verified"}))
    }).collect()
}

/// The test-release route may read only the bridge's normalized, allowlisted
/// object. It never returns the surrounding source-record JSON.
fn test_release_allowlisted_detail(source_id: &str, normalized: &str) -> Value {
    let Ok(Value::Object(source)) = serde_json::from_str::<Value>(normalized) else {
        return json!({});
    };
    let mut detail = serde_json::Map::new();
    let names = source
        .get("alternate_names")
        .and_then(Value::as_array)
        .map(|values| {
            values
                .iter()
                .filter_map(Value::as_str)
                .filter(|value| !value.trim().is_empty() && value.len() <= 200)
                .take(32)
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if !names.is_empty() {
        detail.insert("alternate_names".into(), json!(names));
    }
    for field in ["species_slaughtered", "processing_activities"] {
        let Some(Value::Object(flags)) = source.get(field) else {
            continue;
        };
        let safe = flags
            .iter()
            .filter(|(key, value)| {
                !key.is_empty()
                    && key.len() <= 120
                    && match value {
                        Value::Bool(_) => true,
                        Value::String(text) => text.len() <= 80,
                        _ => false,
                    }
            })
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect::<serde_json::Map<_, _>>();
        if !safe.is_empty() {
            detail.insert(field.into(), Value::Object(safe));
        }
    }
    if let Some(Value::Array(categories)) = source.get("source_volume_categories") {
        let safe = categories
            .iter()
            .filter_map(Value::as_object)
            .filter_map(|category| {
                let code = category.get("code")?.as_str()?;
                let provenance = category.get("provenance")?.as_str()?;
                (!code.is_empty() && code.len() <= 80 && !provenance.is_empty() && provenance.len() <= 120)
                    .then(|| json!({"code": code, "provenance": provenance}))
            })
            .take(32)
            .collect::<Vec<_>>();
        if !safe.is_empty() {
            detail.insert("source_volume_categories".into(), json!(safe));
        }
    }
    let ranges = fsis_source_volume_ranges(source_id, &Value::Object(detail.clone()));
    if !ranges.is_empty() {
        detail.insert(
            "derived_source_volume_ranges".into(),
            json!(ranges.into_iter().take(32).collect::<Vec<_>>()),
        );
    }
    for field in [
        "establishment_id",
        "establishment_number",
        "grant_date",
        "activity_code",
        "activity_label",
    ] {
        if let Some(value) = source.get(field).and_then(Value::as_str)
            && !value.trim().is_empty()
            && value.len() <= 200
        {
            let output = match field {
                "activity_code" => "native_activity_code",
                "activity_label" => "native_activity_label",
                _ => field,
            };
            detail.insert(output.into(), json!(value));
        }
    }
    Value::Object(detail)
}

/// Activity codes and labels are bridge-selected typed arrays, separate from
/// the normalized facility object. Keep only their first paired native values:
/// the private detail contract is deliberately scalar and never exposes the
/// source record's surrounding payload.
fn test_release_native_activity_detail(codes: &str, labels: &str) -> Value {
    fn first_safe_string(input: &str, maximum: usize) -> Option<String> {
        serde_json::from_str::<Value>(input)
            .ok()?
            .as_array()?
            .iter()
            .filter_map(Value::as_str)
            .find(|value| !value.trim().is_empty() && value.len() <= maximum)
            .map(str::to_owned)
    }

    let mut detail = serde_json::Map::new();
    if let Some(code) = first_safe_string(codes, 160) {
        detail.insert("native_activity_code".into(), json!(code));
    }
    if let Some(label) = first_safe_string(labels, 500) {
        detail.insert("native_activity_label".into(), json!(label));
    }
    Value::Object(detail)
}

const APHIS_ANNUAL_REPORT_SOURCE_URL: &str =
    "https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary";
const APHIS_REGISTRATION_CERTIFICATE_ALIAS_VERSION: &str =
    "aphis-registration-number-is-certificate-v1";
const APHIS_REGISTRATION_ESTABLISHMENT_PREFIX: &str = "aphis-registration:";
const APHIS_ANNUAL_REPORT_SPECIES: [(&str, &str); 10] = [
    ("Dogs", "Dogs"),
    ("Cats", "Cats"),
    ("Guinea Pigs", "GuineaPigs"),
    ("Hamsters", "Hamsters"),
    ("Rabbits", "Rabbits"),
    ("Non-Human Primates", "NonHumanPrimates"),
    ("Sheep", "Sheep"),
    ("Pigs", "Pigs"),
    ("Other Farm Animals", "OtherFarmAnimals"),
    ("All Other Animals", "AllOtherAnimals"),
];

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct AphisAnnualSpeciesCount {
    species: String,
    count: i64,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct AphisAnnualSafeProvenance {
    source_id: String,
    evidence_type: String,
    match_method: String,
    matched_identifier_types: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    identifier_alias_mapping: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct AphisAnnualReportDetail {
    fiscal_year: String,
    species_counts: Vec<AphisAnnualSpeciesCount>,
    source_url: String,
    safe_provenance: AphisAnnualSafeProvenance,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct AphisDatedInspectionDetail {
    inspection_date: String,
    source_url: String,
    safe_provenance: AphisAnnualSafeProvenance,
}

fn aphis_safe_source_url(value: Option<String>) -> Option<String> {
    let value = value?;
    let parsed = reqwest::Url::parse(&value).ok()?;
    matches!(parsed.scheme(), "https" | "http").then_some(value)
}

fn aphis_nonnegative_count(value: &Value) -> Option<i64> {
    match value {
        Value::Number(number) => number.as_i64().filter(|count| *count >= 0),
        Value::String(text) => text.trim().parse::<i64>().ok().filter(|count| *count >= 0),
        _ => None,
    }
}

fn aphis_annual_report_detail(
    fiscal_year: &str,
    source_values: &Value,
    matched_identifier_types: Vec<String>,
    certificate_from_registration_alias: bool,
) -> Option<AphisAnnualReportDetail> {
    if fiscal_year.len() != 4 || !fiscal_year.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let source_values = source_values.as_object()?;
    let species_counts = APHIS_ANNUAL_REPORT_SPECIES
        .iter()
        .filter_map(|(source_column, species)| {
            aphis_nonnegative_count(source_values.get(*source_column)?)
                .map(|count| AphisAnnualSpeciesCount { species: (*species).into(), count })
        })
        .take(10)
        .collect::<Vec<_>>();
    if species_counts.is_empty() || matched_identifier_types.is_empty() {
        return None;
    }
    Some(AphisAnnualReportDetail {
        fiscal_year: fiscal_year.into(),
        species_counts,
        source_url: APHIS_ANNUAL_REPORT_SOURCE_URL.into(),
        safe_provenance: AphisAnnualSafeProvenance {
            source_id: "us.aphis.annual-reports".into(),
            evidence_type: "annual_reports".into(),
            match_method: "exact_source_identifier".into(),
            matched_identifier_types,
            identifier_alias_mapping: certificate_from_registration_alias
                .then(|| APHIS_REGISTRATION_CERTIFICATE_ALIAS_VERSION.into()),
        },
    })
}

fn aphis_registration_certificate_alias(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.len() == 9
        && bytes[2] == b'-'
        && bytes[4] == b'-'
        && bytes[..2].iter().all(u8::is_ascii_digit)
        && bytes[5..].iter().all(u8::is_ascii_digit)
        && matches!(bytes[3], b'R' | b'F' | b'V' | b'G')
    {
        Some(value.into())
    } else {
        None
    }
}

/// Report search includes APHIS registration classes beyond research, license,
/// veterinary, and exhibitor classes used by the annual evidence alias. Keep
/// this broader shape check local to the live report search: it must not
/// silently expand annual-event identity matching elsewhere.
fn aphis_report_search_certificate(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.len() == 9
        && bytes[2] == b'-'
        && bytes[4] == b'-'
        && bytes[..2].iter().all(u8::is_ascii_digit)
        && bytes[5..].iter().all(u8::is_ascii_digit)
        && bytes[3].is_ascii_uppercase()
    {
        Some(value.into())
    } else {
        None
    }
}

fn aphis_candidate_native_identifiers(normalized: &str) -> (Option<String>, Option<String>, bool) {
    let Ok(normalized) = serde_json::from_str::<Value>(normalized) else {
        return (None, None, false);
    };
    let native = normalized.get("source_native_ids").and_then(Value::as_object);
    let identifier = |key: &str| {
        native
            .and_then(|values| values.get(key))
            .or_else(|| normalized.get(key))
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
    };
    let certificate = identifier("certificate_number");
    if certificate.is_some() {
        return (certificate, identifier("customer_number"), false);
    }
    // APHIS's FY24 Form 7023 instructions identify a research facility's
    // registration number as its certificate number. The annual-summary scope
    // is R/F/V/G certificates; retain this versioned, format-bound alias
    // without changing the native value or inferring a customer number.
    let certificate = native
        .and_then(|values| values.get("aphis_license_number"))
        .and_then(Value::as_str)
        .and_then(aphis_registration_certificate_alias)
        .or_else(|| {
            normalized
                .get("establishment_id")
                .and_then(Value::as_str)
                .and_then(|value| value.strip_prefix(APHIS_REGISTRATION_ESTABLISHMENT_PREFIX))
                .and_then(aphis_registration_certificate_alias)
        });
    let certificate_from_registration_alias = certificate.is_some();
    (certificate, identifier("customer_number"), certificate_from_registration_alias)
}

async fn aphis_annual_reports_for_candidate(
    client: &tokio_postgres::Client,
    facility_source_id: &str,
    facility_normalized: &str,
) -> Result<Vec<AphisAnnualReportDetail>, tokio_postgres::Error> {
    let (certificate_number, customer_number, certificate_from_registration_alias) = aphis_candidate_native_identifiers(facility_normalized);
    if certificate_number.is_none() && customer_number.is_none() {
        return Ok(Vec::new());
    }
    let rows = client.query(
        r#"WITH candidate_identifiers AS (
                SELECT $1::text AS source_id,$2::text AS certificate_number,$3::text AS customer_number
            ), exact_reports AS (
                SELECT DISTINCT ON (event.event_period)
                    event.event_period, annual_record.raw_fields->'source_values' AS source_values,
                    ARRAY_AGG(DISTINCT link.target_identifier_type ORDER BY link.target_identifier_type) AS matched_identifier_types,
                    event.observed_at
                FROM uec.graph_evidence_events event
                JOIN uec.source_records annual_record ON annual_record.source_record_id=event.source_record_id
                JOIN uec.graph_evidence_links link ON link.evidence_event_id=event.evidence_event_id
                JOIN candidate_identifiers candidate ON candidate.source_id=link.target_source_id
                WHERE event.source_id='us.aphis.annual-reports'
                  AND event.event_type='annual_reports'
                  AND event.event_period ~ '^[0-9]{4}$'
                  AND link.match_method='exact_source_identifier'
                  AND ((link.target_identifier_type='certificate_number' AND link.target_source_identifier=candidate.certificate_number)
                    OR (link.target_identifier_type='customer_number' AND link.target_source_identifier=candidate.customer_number))
                GROUP BY event.evidence_event_id,event.event_period,annual_record.raw_fields,event.observed_at
                ORDER BY event.event_period DESC NULLS LAST,event.observed_at DESC,event.evidence_event_id DESC
            )
            SELECT event_period,source_values::text,matched_identifier_types
            FROM exact_reports
            ORDER BY event_period DESC NULLS LAST,observed_at DESC
            LIMIT 5"#,
        &[&facility_source_id, &certificate_number, &customer_number],
    ).await?;
    Ok(rows.into_iter().filter_map(|row| {
        let fiscal_year = row.get::<_, Option<String>>(0)?;
        let source_values = serde_json::from_str::<Value>(row.get::<_, String>(1).as_str()).ok()?;
        let matched_identifier_types = row.get::<_, Vec<String>>(2);
        aphis_annual_report_detail(&fiscal_year, &source_values, matched_identifier_types, certificate_from_registration_alias)
    }).collect())
}

async fn aphis_dated_inspections_for_candidate(
    client: &tokio_postgres::Client,
    facility_source_id: &str,
    facility_normalized: &str,
) -> Result<Vec<AphisDatedInspectionDetail>, tokio_postgres::Error> {
    let (certificate_number, customer_number, certificate_from_registration_alias) = aphis_candidate_native_identifiers(facility_normalized);
    if certificate_number.is_none() && customer_number.is_none() {
        return Ok(Vec::new());
    }
    let rows = client.query(
        r#"WITH candidate_identifiers AS (
                SELECT $1::text AS source_id,$2::text AS certificate_number,$3::text AS customer_number
            ), exact_inspections AS (
                SELECT DISTINCT ON (event.event_date)
                    event.event_date::text AS inspection_date,
                    annual_record.raw_fields->'source_values'->>'__capture_source_url' AS source_url,
                    ARRAY_AGG(DISTINCT link.target_identifier_type ORDER BY link.target_identifier_type) AS matched_identifier_types,
                    event.observed_at,event.evidence_event_id
                FROM uec.graph_evidence_events event
                JOIN uec.source_records annual_record ON annual_record.source_record_id=event.source_record_id
                JOIN uec.graph_evidence_links link ON link.evidence_event_id=event.evidence_event_id
                JOIN candidate_identifiers candidate ON candidate.source_id=link.target_source_id
                WHERE event.source_id='us.inspections'
                  AND event.event_type='inspections'
                  AND event.event_date IS NOT NULL
                  AND link.match_method='exact_source_identifier'
                  AND ((link.target_identifier_type='certificate_number' AND link.target_source_identifier=candidate.certificate_number)
                    OR (link.target_identifier_type='customer_number' AND link.target_source_identifier=candidate.customer_number))
                GROUP BY event.evidence_event_id,event.event_date,annual_record.raw_fields,event.observed_at
                ORDER BY event.event_date DESC,event.observed_at DESC,event.evidence_event_id DESC
            )
            SELECT inspection_date,source_url,matched_identifier_types
            FROM exact_inspections
            ORDER BY inspection_date DESC
            LIMIT 5"#,
        &[&facility_source_id, &certificate_number, &customer_number],
    ).await?;
    Ok(rows.into_iter().filter_map(|row| {
        let inspection_date = row.get::<_, Option<String>>(0)?;
        let source_url = aphis_safe_source_url(row.get(1))?;
        let matched_identifier_types = row.get::<_, Vec<String>>(2);
        (inspection_date.len() == 10
            && inspection_date.as_bytes().get(4) == Some(&b'-')
            && inspection_date.as_bytes().get(7) == Some(&b'-')
            && !matched_identifier_types.is_empty())
            .then(|| AphisDatedInspectionDetail {
                inspection_date,
                source_url,
                safe_provenance: AphisAnnualSafeProvenance {
                    source_id: "us.inspections".into(),
                    evidence_type: "inspections".into(),
                    match_method: "exact_source_identifier".into(),
                    matched_identifier_types,
                    identifier_alias_mapping: certificate_from_registration_alias
                        .then(|| APHIS_REGISTRATION_CERTIFICATE_ALIAS_VERSION.into()),
                },
            })
    }).collect())
}

pub async fn get_dev_test_release_locations_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<DevTestReleaseLocationParams>,
) -> impl IntoResponse {
    if !test_release_auth(&headers, &state) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "test release database unavailable",
        );
    };
    let profile = params.profile.as_deref().unwrap_or("official");
    let Some(release_id) = state.dev_test_release_id.as_deref() else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let mut client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let Some((test_only, candidate_only)) = test_release_flags(&client, release_id).await else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let limit = params
        .limit
        .as_deref()
        .unwrap_or("100")
        .parse::<i64>()
        .ok()
        .filter(|v| (1..=1000).contains(v))
        .unwrap_or(0);
    if limit == 0 {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_limit",
            "limit must be between 1 and 1000",
        );
    }
    if params.cursor.is_some() && params.offset.is_some() {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "cursor_offset_conflict",
            "cursor and offset cannot be combined",
        );
    }
    let cursor = match params.cursor.as_deref() {
        Some(value) => match value.parse::<uuid::Uuid>() {
            Ok(value) => Some(value),
            Err(_) => {
                return v2_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_cursor",
                    "cursor must be a facility UUID",
                );
            }
        },
        None => None,
    };
    let search_text = params.q.as_deref().map(|value| {
        value
            .trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    });
    if params
        .q
        .as_deref()
        .is_some_and(|value| value.trim().is_empty() || value.len() > 120)
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "q must be non-empty and at most 120 characters",
        );
    }
    if let Some(message) = test_release_filter_error(&params) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_filter", message);
    }
    if params.source_id.as_deref().is_some_and(|value| {
        value.is_empty()
            || value.len() > 120
            || !value.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'_' | b'-' | b',')
            })
    }) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "source_id is invalid",
        );
    }
    if [
        params.country_code.as_deref(),
        params.category.as_deref(),
        params.activity.as_deref(),
    ]
    .into_iter()
    .flatten()
    .any(|value| {
        value.is_empty()
            || value.len() > 200
            || value.split(',').any(|part| {
                part.is_empty() || part.len() > 160 || part.chars().any(char::is_control)
            })
    }) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "candidate filter is invalid",
        );
    }
    let query_limit = limit + 1;
    // release_members is unique by (release_id, facility_id). Keep the full
    // eligibility predicate in one materialized, release-scoped snapshot, then
    // count that snapshot before applying the cursor. The previous count query
    // and page query repeated this expensive policy path independently.
    let transaction = match client.build_transaction().read_only(true).start().await {
        Ok(transaction) => transaction,
        Err(error) => {
            log_test_release_query_error("candidate_locations", &error);
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "test_release_query_failed",
                "test release unavailable",
            );
        }
    };
    if let Err(error) = transaction
        .batch_execute("SET LOCAL max_parallel_workers_per_gather = 0")
        .await
    {
        log_test_release_query_error("candidate_locations", &error);
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "test_release_query_failed",
            "test release unavailable",
        );
    }
    let mut rows = match transaction.query(r#"WITH matched AS MATERIALIZED (
        SELECT member.facility_id, member.observation_id
        FROM uec.release_members member JOIN uec.releases r ON r.release_id=member.release_id
        JOIN uec.observations o ON o.observation_id=member.observation_id JOIN uec.facilities f ON f.facility_id=member.facility_id
        JOIN uec.source_records record ON record.source_record_id=o.source_record_id
        LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=member.release_id
        WHERE r.release_id=$1 AND r.status='candidate' AND (r.test_only=true OR r.summary->>'candidate_only'='true') AND record.source_state NOT IN ('rejected','superseded')
          AND COALESCE(review.privacy_screening_status,'pending') <> 'failed' AND COALESCE(review.factual_review_status,'unreviewed') <> 'rejected'
          -- Keep candidate list aligned with the map's default discovery scope.
          -- This does not delete or alter source evidence outside that scope.
          AND COALESCE(record.raw_fields->'normalized'->>'in_default_map_scope', '') <> 'false'
          AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted restricted WHERE restricted.source_record_id=o.source_record_id)
          AND ($2::text IS NULL OR f.country_code=ANY(string_to_array($2,','))) AND ($3::text IS NULL OR (ARRAY[o.classification_category] || COALESCE(ARRAY(SELECT CASE value WHEN 'processing' THEN 'processing_and_preparation' ELSE value END FROM jsonb_array_elements_text(COALESCE(record.raw_fields->'normalized'->'activity_categories','[]'::jsonb)) value WHERE value='processing' OR value=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified'])),ARRAY[]::text[])) && string_to_array($3,','))
          AND ($4::text IS NULL OR record.source_id=ANY(string_to_array($4,',')))
          AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(record.raw_fields->'source_activity_codes','[]'::jsonb)) code WHERE record.source_id || ':' || replace(replace(replace(replace(replace(code,'%','%25'),' ','%20'),'/','%2F'),':','%3A'),',','%2C') = ANY(string_to_array($5,','))))
          AND ($6::text IS NULL OR COALESCE(NULLIF(record.raw_fields->'normalized'->>'facility_display_name',''),NULLIF(f.canonical_name,''),'') ILIKE '%' || $6 || '%' ESCAPE '\' OR COALESCE(f.city,'') ILIKE '%' || $6 || '%' ESCAPE '\' OR COALESCE(record.raw_fields->'normalized'->>'alternate_names','') ILIKE '%' || $6 || '%' ESCAPE '\' OR record.source_id ILIKE '%' || $6 || '%' ESCAPE '\' OR o.classification_category ILIKE '%' || $6 || '%' ESCAPE '\')
    ), total AS (
        SELECT count(*)::bigint AS total_count FROM matched
    ), page AS (
        SELECT * FROM matched
        WHERE ($7::uuid IS NULL OR facility_id > $7)
        ORDER BY facility_id LIMIT $8
    )
    SELECT page.facility_id,COALESCE(NULLIF(record.raw_fields->'normalized'->>'facility_display_name',''),NULLIF(f.canonical_name,'')),f.country_code,f.city,o.classification_category,
        CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN 'exact' ELSE 'unmapped' END,
        CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN ST_Y(g.result::geometry) ELSE NULL END,
        CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN ST_X(g.result::geometry) ELSE NULL END,
        review.factual_review_status,review.privacy_screening_status,review.maintainer_approval,review.reviewer_role,
        source.origin_type, source.source_id, source.name, source.official_url, r.ruleset_version, artifact.retrieved_at,
        (COALESCE(record.raw_fields->'normalized','{}'::jsonb) || CASE WHEN o.observation->'display_location' IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('display_location', o.observation->'display_location') END)::text, COALESCE(record.raw_fields->'source_activity_codes','[]'::jsonb)::text,
        total.total_count, ST_Y(o.coordinate::geometry), ST_X(o.coordinate::geometry), o.coordinate_precision, o.coordinate_review_status,
        ST_Y(city.reference_location::geometry), ST_X(city.reference_location::geometry)
        FROM total LEFT JOIN page ON true
        LEFT JOIN uec.observations o ON o.observation_id=page.observation_id LEFT JOIN uec.facilities f ON f.facility_id=page.facility_id
        LEFT JOIN uec.source_records record ON record.source_record_id=o.source_record_id LEFT JOIN uec.sources source ON source.source_id=record.source_id
        LEFT JOIN uec.raw_artifacts artifact ON artifact.artifact_id=record.artifact_id LEFT JOIN uec.releases r ON r.release_id=$1
        LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=$1
        LEFT JOIN LATERAL (SELECT result FROM uec.geocode_results WHERE source_record_id=o.source_record_id AND status='accepted' AND result IS NOT NULL ORDER BY queried_at DESC,geocode_result_id DESC LIMIT 1) g ON true
        LEFT JOIN LATERAL (SELECT reference_location FROM uec.city_reference_points WHERE country_code=f.country_code AND lower(city_name)=lower(f.city) AND (postal_code IS NULL OR postal_code=f.postal_code) ORDER BY postal_code NULLS LAST LIMIT 1) city ON true
        ORDER BY page.facility_id"#, &[&release_id,&params.country_code,&params.category,&params.source_id,&params.activity,&search_text,&cursor,&query_limit]).await {
        Ok(rows) => rows,
        Err(error) => {
            log_test_release_query_error("candidate_locations", &error);
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "test_release_query_failed",
                "test release unavailable",
            );
        }
    };
    let total_count = rows.first().map(|row| row.get::<_, i64>(20)).unwrap_or(0);
    if rows.first().is_some_and(|row| row.get::<_, Option<uuid::Uuid>>(0).is_none()) {
        rows.clear();
    }
    if let Err(error) = transaction.commit().await {
        log_test_release_query_error("candidate_locations", &error);
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "test_release_query_failed",
            "test release unavailable",
        );
    }
    let has_next = rows.len() > limit as usize;
    if has_next {
        rows.truncate(limit as usize);
    }
    let data = rows.into_iter().map(|row| {
        let category: String = row.get(4);
        let source_id: String = row.get(13);
        let normalized: String = row.get(18);
        let activity_codes: String = row.get(19);
        let geometry = test_release_display_geometry(&source_id, row.get::<_, String>(2).as_str(), &normalized, row.get(21), row.get(22), row.get::<_, Option<String>>(23).as_deref(), row.get::<_, Option<String>>(24).as_deref(), row.get(25), row.get(26));
        json!({"facility_id":row.get::<_,uuid::Uuid>(0),"canonical_name":row.get::<_,Option<String>>(1),"country_code":row.get::<_,String>(2),"city":row.get::<_,Option<String>>(3),"category":category,"category_keys":test_release_category_keys(&category, &normalized),"activity_keys":test_release_activity_keys(&source_id, &activity_codes),"publication_profile":profile,"factual_review_status":row.get::<_,Option<String>>(8).unwrap_or("unreviewed".into()),"privacy_screening_status":row.get::<_,Option<String>>(9).unwrap_or("pending".into()),"project_approval":"not-approved","reviewer_role":row.get::<_,Option<String>>(11),"publication_warning":"Private candidate preview","display_precision":geometry["display_precision"].clone(),"latitude":geometry["latitude"].clone(),"longitude":geometry["longitude"].clone(),"geometry_provenance":geometry["geometry_provenance"].clone(),"source_location_role":geometry["source_location_role"].clone(),"first_observed_at":null,"last_observed_at":null,"observation_count":null,"lifecycle_status":"status_unknown","source_type":row.get::<_,String>(12),"release_id":release_id,"release_ruleset_version":row.get::<_,String>(16),"provenance_source_id":source_id,"provenance_source_name":row.get::<_,String>(14),"provenance_source_url":row.get::<_,String>(15),"provenance_retrieved_at":row.get::<_,chrono::DateTime<chrono::Utc>>(17)})
    }).collect::<Vec<_>>();
    let mut meta = test_release_meta(release_id, profile, test_only, candidate_only);
    meta["result_count"] = json!(data.len());
    meta["total_count"] = json!(total_count);
    meta["next_cursor"] = json!(if has_next {
        data.last().and_then(|row| row.get("facility_id")).cloned()
    } else {
        None::<serde_json::Value>
    });
    Json(json!({"data":data,"meta":meta})).into_response()
}

async fn test_release_detail_display_geometry(
    client: &tokio_postgres::Client,
    release_id: &str,
    facility_id: uuid::Uuid,
) -> Result<Value, ()> {
    let fallback = || {
        json!({
            "display_precision": "unmapped",
            "latitude": Value::Null,
            "longitude": Value::Null,
            "geometry_provenance": {"kind":"unmapped"},
            "coordinate_method": Value::Null,
        })
    };
    let row = match client.query_opt(
        r#"SELECT
              CASE
                WHEN o.coordinate IS NOT NULL
                 AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                 AND ST_Y(o.coordinate::geometry) BETWEEN -90 AND 90
                 AND ST_X(o.coordinate::geometry) BETWEEN -180 AND 180
                 AND (ST_X(o.coordinate::geometry) <> 0 OR ST_Y(o.coordinate::geometry) <> 0)
                  THEN COALESCE(o.coordinate_precision, 'source_reported')
                WHEN o.coordinate IS NULL AND city.reference_location IS NOT NULL
                 AND ST_Y(city.reference_location::geometry) BETWEEN -90 AND 90
                 AND ST_X(city.reference_location::geometry) BETWEEN -180 AND 180
                 AND (ST_X(city.reference_location::geometry) <> 0 OR ST_Y(city.reference_location::geometry) <> 0)
                  THEN 'city'
                ELSE 'unmapped'
              END AS display_precision,
              CASE WHEN o.coordinate IS NOT NULL
                 AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                 AND ST_Y(o.coordinate::geometry) BETWEEN -90 AND 90 AND ST_X(o.coordinate::geometry) BETWEEN -180 AND 180
                 AND (ST_X(o.coordinate::geometry) <> 0 OR ST_Y(o.coordinate::geometry) <> 0)
                   THEN ST_Y(o.coordinate::geometry)
                   WHEN o.coordinate IS NULL AND city.reference_location IS NOT NULL
                 AND ST_Y(city.reference_location::geometry) BETWEEN -90 AND 90 AND ST_X(city.reference_location::geometry) BETWEEN -180 AND 180
                 AND (ST_X(city.reference_location::geometry) <> 0 OR ST_Y(city.reference_location::geometry) <> 0)
                   THEN ST_Y(city.reference_location::geometry) END AS latitude,
              CASE WHEN o.coordinate IS NOT NULL
                 AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                 AND ST_Y(o.coordinate::geometry) BETWEEN -90 AND 90 AND ST_X(o.coordinate::geometry) BETWEEN -180 AND 180
                 AND (ST_X(o.coordinate::geometry) <> 0 OR ST_Y(o.coordinate::geometry) <> 0)
                   THEN ST_X(o.coordinate::geometry)
                   WHEN o.coordinate IS NULL AND city.reference_location IS NOT NULL
                 AND ST_Y(city.reference_location::geometry) BETWEEN -90 AND 90 AND ST_X(city.reference_location::geometry) BETWEEN -180 AND 180
                 AND (ST_X(city.reference_location::geometry) <> 0 OR ST_Y(city.reference_location::geometry) <> 0)
                   THEN ST_X(city.reference_location::geometry) END AS longitude,
              CASE WHEN o.coordinate IS NOT NULL
                 AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                 AND ST_Y(o.coordinate::geometry) BETWEEN -90 AND 90 AND ST_X(o.coordinate::geometry) BETWEEN -180 AND 180
                 AND (ST_X(o.coordinate::geometry) <> 0 OR ST_Y(o.coordinate::geometry) <> 0)
                   THEN jsonb_build_object('kind','source_coordinate','method','source_coordinate','precision',COALESCE(o.coordinate_precision, 'source_reported'))
                   WHEN o.coordinate IS NULL AND city.reference_location IS NOT NULL
                 AND ST_Y(city.reference_location::geometry) BETWEEN -90 AND 90 AND ST_X(city.reference_location::geometry) BETWEEN -180 AND 180
                 AND (ST_X(city.reference_location::geometry) <> 0 OR ST_Y(city.reference_location::geometry) <> 0)
                   THEN jsonb_build_object('kind','city_reference','method','city_reference','precision','city')
                   ELSE jsonb_build_object('kind','unmapped') END::text AS geometry_provenance,
              CASE WHEN o.coordinate IS NOT NULL
                 AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                 AND ST_Y(o.coordinate::geometry) BETWEEN -90 AND 90 AND ST_X(o.coordinate::geometry) BETWEEN -180 AND 180
                 AND (ST_X(o.coordinate::geometry) <> 0 OR ST_Y(o.coordinate::geometry) <> 0)
                   THEN 'source_coordinate'
                   WHEN o.coordinate IS NULL AND city.reference_location IS NOT NULL
                 AND ST_Y(city.reference_location::geometry) BETWEEN -90 AND 90 AND ST_X(city.reference_location::geometry) BETWEEN -180 AND 180
                 AND (ST_X(city.reference_location::geometry) <> 0 OR ST_Y(city.reference_location::geometry) <> 0)
                   THEN 'city_reference' END AS coordinate_method,
              source.source_id, f.country_code, (COALESCE(sr.raw_fields->'normalized','{}'::jsonb) || CASE WHEN o.observation->'display_location' IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('display_location', o.observation->'display_location') END)::text,
              ST_Y(o.coordinate::geometry), ST_X(o.coordinate::geometry), o.coordinate_precision, o.coordinate_review_status,
              ST_Y(city.reference_location::geometry), ST_X(city.reference_location::geometry)
           FROM uec.release_members m
           JOIN uec.releases r ON r.release_id=m.release_id
           JOIN uec.observations o ON o.observation_id=m.observation_id
           JOIN uec.facilities f ON f.facility_id=m.facility_id
           JOIN uec.source_records sr ON sr.source_record_id=o.source_record_id
           JOIN uec.sources source ON source.source_id=sr.source_id
           LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=m.release_id
           LEFT JOIN LATERAL (
             SELECT reference_location FROM uec.city_reference_points
             WHERE country_code=f.country_code AND lower(city_name)=lower(f.city)
               AND (postal_code IS NULL OR postal_code=f.postal_code)
             ORDER BY postal_code NULLS LAST LIMIT 1
           ) city ON true
          WHERE m.release_id=$1 AND r.status='candidate'
            AND (r.test_only=true OR r.summary->>'candidate_only'='true')
            AND m.facility_id=$2 AND sr.source_state NOT IN ('rejected','superseded')
            AND COALESCE(review.privacy_screening_status,'pending') <> 'failed'
            AND COALESCE(review.factual_review_status,'unreviewed') <> 'rejected'
            AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=o.source_record_id)"#,
        &[&release_id, &facility_id],
    ).await {
        Ok(Some(row)) => row,
        Ok(None) => return Ok(fallback()),
        Err(error) => {
            log_test_release_query_error("candidate_location_detail_geometry", &error);
            return Err(());
        }
    };
    Ok(test_release_display_geometry(
        row.get::<_, String>(5).as_str(), row.get::<_, String>(6).as_str(), row.get::<_, String>(7).as_str(),
        row.get(8), row.get(9), row.get::<_, Option<String>>(10).as_deref(), row.get::<_, Option<String>>(11).as_deref(), row.get(12), row.get(13),
    ))
}

pub async fn get_dev_test_release_location_detail_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(facility_id): Path<uuid::Uuid>,
    Query(params): Query<ProfileParams>,
) -> impl IntoResponse {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !test_release_auth(&headers, &state) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "test release database unavailable",
        );
    };
    let Some(release_id) = state.dev_test_release_id.as_deref() else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let Some((test_only, candidate_only)) = test_release_flags(&client, release_id).await else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let row=match client.query_opt("SELECT f.facility_id,COALESCE(NULLIF(sr.raw_fields->'normalized'->>'facility_display_name',''),NULLIF(f.canonical_name,'')),f.country_code,f.city,o.classification_category,COALESCE(review.factual_review_status,'unreviewed'),COALESCE(review.privacy_screening_status,'pending'),o.coordinate_review_status,source.origin_type,source.source_id,source.name,source.official_url,artifact.retrieved_at,r.ruleset_version,CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN 'exact' ELSE 'unmapped' END,CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN ST_Y(g.result::geometry) ELSE NULL END,CASE WHEN o.coordinate_review_status='approved' AND g.result IS NOT NULL THEN ST_X(g.result::geometry) ELSE NULL END,COALESCE(sr.raw_fields->'normalized','{}'::jsonb)::text,COALESCE(sr.raw_fields->'source_activity_codes','[]'::jsonb)::text,COALESCE(sr.raw_fields->'source_activity_labels','[]'::jsonb)::text FROM uec.release_members m JOIN uec.releases r ON r.release_id=m.release_id JOIN uec.observations o ON o.observation_id=m.observation_id JOIN uec.facilities f ON f.facility_id=m.facility_id JOIN uec.source_records sr ON sr.source_record_id=o.source_record_id JOIN uec.sources source ON source.source_id=sr.source_id JOIN uec.raw_artifacts artifact ON artifact.artifact_id=sr.artifact_id LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=m.release_id LEFT JOIN LATERAL (SELECT result FROM uec.geocode_results WHERE source_record_id=o.source_record_id AND status='accepted' AND result IS NOT NULL ORDER BY queried_at DESC LIMIT 1) g ON true WHERE r.release_id=$1 AND r.status='candidate' AND (r.test_only=true OR r.summary->>'candidate_only'='true') AND f.facility_id=$2 AND sr.source_state NOT IN ('rejected','superseded') AND COALESCE(review.privacy_screening_status,'pending') <> 'failed' AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=o.source_record_id)", &[&release_id,&facility_id]).await {Ok(r)=>r,Err(_)=>return v2_error(StatusCode::SERVICE_UNAVAILABLE,"test_release_query_failed","test release unavailable")};
    let Some(row) = row else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "location_not_found",
            "test release location not found",
        );
    };
    let display_geometry = match test_release_detail_display_geometry(&client, release_id, facility_id).await {
        Ok(geometry) => geometry,
        Err(()) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "test_release_query_failed", "test release unavailable"),
    };
    let category: String = row.get(4);
    let source_id: String = row.get(9);
    let normalized: String = row.get(17);
    let activity_codes: String = row.get(18);
    let mut item = json!({"facility_id":row.get::<_,uuid::Uuid>(0),"canonical_name":row.get::<_,Option<String>>(1),"country_code":row.get::<_,String>(2),"city":row.get::<_,Option<String>>(3),"category":category,"category_keys":test_release_category_keys(&category, &normalized),"activity_keys":test_release_activity_keys(&source_id, &activity_codes),"publication_profile":profile,"factual_review_status":row.get::<_,String>(5),"privacy_screening_status":row.get::<_,String>(6),"project_approval":"not-approved","publication_warning":"Private corrected candidate — not project-approved or published","display_precision":display_geometry["display_precision"].clone(),"latitude":display_geometry["latitude"].clone(),"longitude":display_geometry["longitude"].clone(),"geometry_provenance":display_geometry["geometry_provenance"].clone(),"coordinate_method":display_geometry["coordinate_method"].clone(),"source_location_role":display_geometry["source_location_role"].clone(),"release_id":release_id,"release_ruleset_version":row.get::<_,String>(13),"provenance_source_id":source_id,"provenance_source_name":row.get::<_,String>(10),"provenance_source_url":row.get::<_,String>(11),"provenance_retrieved_at":row.get::<_,chrono::DateTime<chrono::Utc>>(12)});
    if let (Some(item_fields), Value::Object(detail)) = (
        item.as_object_mut(),
        test_release_allowlisted_detail(source_id.as_str(), row.get::<_, String>(17).as_str()),
    ) {
        item_fields.extend(detail);
    }
    if let (Some(item_fields), Value::Object(detail)) = (
        item.as_object_mut(),
        test_release_native_activity_detail(
            row.get::<_, String>(18).as_str(),
            row.get::<_, String>(19).as_str(),
        ),
    ) {
        item_fields.extend(detail);
    }
    if let Ok(reports) = aphis_annual_reports_for_candidate(
        &client,
        row.get::<_, String>(9).as_str(),
        row.get::<_, String>(17).as_str(),
    ).await {
        if !reports.is_empty() {
            if let Some(item_fields) = item.as_object_mut() {
                item_fields.insert("aphis_annual_reports".into(), json!(reports));
            }
        }
    }
    if let Ok(inspections) = aphis_dated_inspections_for_candidate(
        &client,
        row.get::<_, String>(9).as_str(),
        row.get::<_, String>(17).as_str(),
    ).await {
        if !inspections.is_empty() {
            if let Some(item_fields) = item.as_object_mut() {
                item_fields.insert("aphis_dated_inspections".into(), json!(inspections));
            }
        }
    }
    let mut meta = test_release_meta(release_id, profile, test_only, candidate_only);
    meta["result_count"] = json!(1);
    Json(json!({"data":item,"meta":meta})).into_response()
}

/// A bounded, authenticated private map projection for the configured
/// candidate release.  It is intentionally independent of public V2 map
/// caches and never carries a name, address, or raw source payload.
pub async fn get_dev_test_release_map_feed_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if !test_release_auth(&headers, &state) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    }
    let (Some(pool), Some(release_id)) = (state.database, state.dev_test_release_id.as_deref())
    else {
        return real_preview_unavailable();
    };
    let Ok(client) = pool.get().await else {
        return real_preview_unavailable();
    };
    let release = match client.query_opt(
        "SELECT md5(COALESCE(summary::text,'') || ':' || ruleset_version), test_only, COALESCE(summary->>'candidate_only'='true',false) FROM uec.releases WHERE release_id=$1 AND status='candidate' AND (test_only=true OR summary->>'candidate_only'='true')",
        &[&release_id],
    ).await {
        Ok(row) => row,
        Err(_) => return real_preview_unavailable(),
    };
    let Some(release) = release else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let snapshot_id: String = release.get(0);
    let test_only: bool = release.get(1);
    let candidate_only: bool = release.get(2);
    let (etag, cache_key) = private_candidate_map_identity(release_id, &snapshot_id);
    if headers
        .get("if-none-match")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value == etag)
    {
        let mut response = StatusCode::NOT_MODIFIED.into_response();
        if let Ok(value) = HeaderValue::from_str(&etag) {
            response.headers_mut().insert("etag", value);
        }
        return response;
    }
    if let Some(entry) = public_map_feed_cache_get(&cache_key) {
        return private_candidate_map_feed_response(entry, &etag);
    }
    // Reuse the existing identity-keyed map-projection build lock. A new
    // candidate client never repeats a completed projection for this snapshot.
    let _build_guard = PUBLIC_MAP_FEED_BUILD_LOCK.lock().await;
    if let Some(entry) = public_map_feed_cache_get(&cache_key) {
        return private_candidate_map_feed_response(entry, &etag);
    }
    let rows = match client.query(
        r#"SELECT m.facility_id, source.source_id, o.classification_category,
                  CASE WHEN o.coordinate IS NOT NULL
                              AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                       THEN 'source_coordinate'
                       WHEN o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                            AND city.reference_location IS NOT NULL THEN 'city_reference' END AS kind,
                  CASE WHEN o.coordinate IS NOT NULL
                              AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                       THEN COALESCE(o.coordinate_precision, 'source_reported')
                       WHEN o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
                            AND city.reference_location IS NOT NULL THEN 'city' END AS precision,
                  ST_Y(COALESCE(o.coordinate, city.reference_location)::geometry) AS latitude,
                  ST_X(COALESCE(o.coordinate, city.reference_location)::geometry) AS longitude,
                  f.country_code, (COALESCE(sr.raw_fields->'normalized','{}'::jsonb) || CASE WHEN o.observation->'display_location' IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('display_location', o.observation->'display_location') END)::text,
                  COALESCE(sr.raw_fields->'source_activity_codes','[]'::jsonb)::text,
                  ST_Y(o.coordinate::geometry), ST_X(o.coordinate::geometry), o.coordinate_precision, o.coordinate_review_status,
                  ST_Y(city.reference_location::geometry), ST_X(city.reference_location::geometry)
             FROM uec.release_members m
             JOIN uec.releases r ON r.release_id=m.release_id
             JOIN uec.observations o ON o.observation_id=m.observation_id
             JOIN uec.facilities f ON f.facility_id=m.facility_id
             JOIN uec.source_records sr ON sr.source_record_id=o.source_record_id
             JOIN uec.sources source ON source.source_id=sr.source_id
             LEFT JOIN uec.publication_review_release_current review
               ON review.source_record_id=o.source_record_id AND review.release_id=m.release_id
             LEFT JOIN LATERAL (
                 SELECT reference_location FROM uec.city_reference_points
                  WHERE country_code=f.country_code AND lower(city_name)=lower(f.city)
                    AND (postal_code IS NULL OR postal_code=f.postal_code)
                  ORDER BY postal_code NULLS LAST LIMIT 1
             ) city ON true
            WHERE m.release_id=$1 AND r.status='candidate'
              AND (r.test_only=true OR r.summary->>'candidate_only'='true')
              AND sr.source_state NOT IN ('rejected','superseded')
             AND COALESCE(review.privacy_screening_status,'pending') <> 'failed'
             AND COALESCE(review.factual_review_status,'unreviewed') <> 'rejected'
             -- Only an explicit normalized false is out of default map scope;
             -- unknown or absent legacy scope remains privately mappable.
             AND COALESCE(sr.raw_fields->'normalized'->>'in_default_map_scope', '') <> 'false'
              AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=o.source_record_id)
              AND o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'
              AND (o.coordinate IS NOT NULL OR city.reference_location IS NOT NULL
                   OR (source.source_id='us.aphis' AND (sr.raw_fields->'normalized' ? 'display_location' OR o.observation ? 'display_location')))
            ORDER BY m.facility_id LIMIT 250001"#,
        &[&release_id],
    ).await {
        Ok(rows) => rows,
        Err(_) => return real_preview_unavailable(),
    };
    if rows.len() > 250_000 {
        return v2_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "candidate_map_too_large",
            "candidate map exceeds its feature limit",
        );
    }
    let points = rows
        .into_iter()
        .filter_map(|row| {
            let category_key: String = row.get(2);
            let normalized: String = row.get(8);
            let source_id: String = row.get(1);
            let geometry = test_release_display_geometry(&source_id, row.get::<_, String>(7).as_str(), &normalized, row.get(10), row.get(11), row.get::<_, Option<String>>(12).as_deref(), row.get::<_, Option<String>>(13).as_deref(), row.get(14), row.get(15));
            let latitude = geometry["latitude"].as_f64()?;
            let longitude = geometry["longitude"].as_f64()?;
            Some(json!({
                "key": row.get::<_, uuid::Uuid>(0),
                "source_id": source_id,
                "kind": geometry["geometry_provenance"]["kind"].clone(),
                "precision": geometry["display_precision"].clone(),
                "latitude": latitude,
                "longitude": longitude,
                "weight": 1,
                "category_key": category_key,
                "category_keys": test_release_category_keys(&category_key, &normalized),
                "country_code": row.get::<_, Option<String>>(7),
                "activity_keys": test_release_activity_keys(&source_id, &row.get::<_, String>(9))
            }))
        })
        .collect::<Vec<_>>();
    let body = Json(json!({
        "api_version":"dev-test-v1",
        "data":{"points":points},
        "meta":{"private_preview":true,"candidate_only":candidate_only,"test_only":test_only,
                 "release_id":release_id,"snapshot_id":snapshot_id,"bounded":true,
                 "scope":"candidate_map","zoom_max":14,
                 "preview_label":"Private candidate preview"}
    }))
    .to_string();
    let entry = public_map_feed_cache_put(cache_key, body, "application/json");
    private_candidate_map_feed_response(entry, &etag)
}

pub async fn get_dev_test_release_facets_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<DevTestReleaseLocationParams>,
) -> impl IntoResponse {
    if !test_release_auth(&headers, &state) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "test release database unavailable",
        );
    };
    let Some(release_id) = state.dev_test_release_id.as_deref() else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let mut client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let Some((test_only, candidate_only)) = test_release_flags(&client, release_id).await else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    if let Some(message) = test_release_filter_error(&params) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_filter", message);
    }
    let search_text = params.q.as_deref().map(|value| value.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let transaction = match client.build_transaction().read_only(true).start().await {
        Ok(transaction) => transaction,
        Err(error) => {
            log_test_release_query_error("candidate_facets", &error);
            return v2_error(StatusCode::SERVICE_UNAVAILABLE, "test_release_query_failed", "test release unavailable");
        }
    };
    if let Err(error) = transaction.batch_execute("SET LOCAL max_parallel_workers_per_gather = 0").await {
        log_test_release_query_error("candidate_facets", &error);
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "test_release_query_failed", "test release unavailable");
    }
    // Facets are a small aggregate result.  Do not transfer every matching record (and its
    // raw JSON) to Rust only to group it again: candidate releases can contain 100k+ records.
    let facet_rows = match transaction.query(r#"
        WITH matched AS MATERIALIZED (
            SELECT m.facility_id, o.source_record_id, f.country_code,
                   o.classification_category, o.coordinate_review_status,
                   source.origin_type, source.source_id,
                   COALESCE(sr.raw_fields->'source_activity_codes', '[]'::jsonb) AS activity_codes,
                   COALESCE(sr.raw_fields->'source_activity_labels', '[]'::jsonb) AS activity_labels,
                   COALESCE(sr.raw_fields->'normalized'->'activity_categories', '[]'::jsonb) AS activity_categories
            FROM uec.release_members m
            JOIN uec.releases r ON r.release_id=m.release_id
            JOIN uec.observations o ON o.observation_id=m.observation_id
            JOIN uec.facilities f ON f.facility_id=m.facility_id
            JOIN uec.source_records sr ON sr.source_record_id=o.source_record_id
            JOIN uec.sources source ON source.source_id=sr.source_id
            LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=m.release_id
            WHERE r.release_id=$1 AND r.status='candidate'
              AND (r.test_only=true OR r.summary->>'candidate_only'='true')
              AND sr.source_state NOT IN ('rejected','superseded')
              AND COALESCE(review.privacy_screening_status,'pending')<>'failed'
              AND COALESCE(review.factual_review_status,'unreviewed')<>'rejected'
              AND COALESCE(sr.raw_fields->'normalized'->>'in_default_map_scope','') <> 'false'
              AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=o.source_record_id)
              AND ($2::text IS NULL OR f.country_code=ANY(string_to_array($2,',')))
              AND ($3::text IS NULL OR (ARRAY[o.classification_category] || COALESCE(ARRAY(SELECT CASE value WHEN 'processing' THEN 'processing_and_preparation' ELSE value END FROM jsonb_array_elements_text(COALESCE(sr.raw_fields->'normalized'->'activity_categories','[]'::jsonb)) value WHERE value='processing' OR value=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified'])),ARRAY[]::text[])) && string_to_array($3,','))
              AND ($4::text IS NULL OR source.source_id=ANY(string_to_array($4,',')))
              AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(sr.raw_fields->'source_activity_codes','[]'::jsonb)) code WHERE source.source_id || ':' || replace(replace(replace(replace(replace(code,'%','%25'),' ','%20'),'/','%2F'),':','%3A'),',','%2C') = ANY(string_to_array($5,','))))
              AND ($6::text IS NULL OR COALESCE(NULLIF(sr.raw_fields->'normalized'->>'facility_display_name',''),NULLIF(f.canonical_name,''),'') ILIKE '%' || $6 || '%' ESCAPE '\' OR COALESCE(f.city,'') ILIKE '%' || $6 || '%' ESCAPE '\' OR COALESCE(sr.raw_fields->'normalized'->>'alternate_names','') ILIKE '%' || $6 || '%' ESCAPE '\' OR source.source_id ILIKE '%' || $6 || '%' ESCAPE '\' OR o.classification_category ILIKE '%' || $6 || '%' ESCAPE '\')
        ),
        accepted_geocodes AS MATERIALIZED (
            SELECT DISTINCT ON (g.source_record_id) g.source_record_id
            FROM uec.geocode_results g
            JOIN (SELECT DISTINCT source_record_id FROM matched) candidate ON candidate.source_record_id=g.source_record_id
            WHERE g.status='accepted' AND g.result IS NOT NULL
            ORDER BY g.source_record_id, g.queried_at DESC, g.geocode_result_id DESC
        ),
        resolved AS MATERIALIZED (
            SELECT matched.*, CASE WHEN coordinate_review_status='approved' AND accepted_geocodes.source_record_id IS NOT NULL THEN 'exact' ELSE 'unmapped' END AS display_precision
            FROM matched LEFT JOIN accepted_geocodes USING (source_record_id)
        ),
        category_values AS (
            SELECT DISTINCT facility_id, CASE WHEN classification_category=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified']) THEN classification_category ELSE 'unclassified' END AS value
            FROM resolved
            UNION
            SELECT DISTINCT facility_id, CASE value WHEN 'processing' THEN 'processing_and_preparation' ELSE value END
            FROM resolved CROSS JOIN LATERAL jsonb_array_elements_text(activity_categories) value
            WHERE value='processing' OR value=ANY(ARRAY['animal_keeping_and_production','slaughter','processing_and_preparation','research_and_animal_use','other_regulated_premises','unclassified'])
        ),
        activity_values AS (
            SELECT source_id || ':' || replace(replace(replace(replace(replace(code,'%','%25'),' ','%20'),'/','%2F'),':','%3A'),',','%2C') AS value,
                   COALESCE(NULLIF(btrim(activity_labels ->> ((ordinality - 1)::integer)), ''), code) AS label
            FROM resolved CROSS JOIN LATERAL jsonb_array_elements_text(activity_codes) WITH ORDINALITY activity(code, ordinality)
            WHERE btrim(code) <> '' AND length(code) <= 160 AND code !~ '[[:cntrl:]]'
              AND length(COALESCE(activity_labels ->> ((ordinality - 1)::integer), code)) <= 500
        ),
        facet_counts AS (
            SELECT 'country_code'::text AS dimension, country_code AS value, country_code AS label, count(*)::bigint AS count FROM resolved GROUP BY country_code
            UNION ALL SELECT 'display_precision', display_precision, display_precision, count(*)::bigint FROM resolved GROUP BY display_precision
            UNION ALL SELECT 'source_type', origin_type, origin_type, count(*)::bigint FROM resolved GROUP BY origin_type
            UNION ALL SELECT 'source_id', source_id, source_id, count(*)::bigint FROM resolved GROUP BY source_id
            UNION ALL SELECT 'category', value, value, count(*)::bigint FROM category_values GROUP BY value
            UNION ALL SELECT 'activity', value, min(label), count(*)::bigint FROM activity_values GROUP BY value
        )
        SELECT dimension, value, label, count FROM facet_counts
        UNION ALL SELECT '_total', '', '', count(*)::bigint FROM matched
        ORDER BY 1, 2
    "#, &[&release_id,&params.country_code,&params.category,&params.source_id,&params.activity,&search_text]).await {
        Ok(rows) => rows,
        Err(error) => {
            log_test_release_query_error("candidate_facets", &error);
            return v2_error(StatusCode::SERVICE_UNAVAILABLE, "test_release_query_failed", "test release unavailable");
        }
    };
    if let Err(error) = transaction.commit().await {
        log_test_release_query_error("candidate_facets", &error);
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "test_release_query_failed", "test release unavailable");
    }
    let mut dims = serde_json::Map::new();
    for name in ["country_code", "category", "activity", "display_precision", "source_type", "source_id"] {
        dims.insert(name.into(), json!([]));
    }
    let mut result_count = 0i64;
    for row in facet_rows {
        let dimension: String = row.get(0);
        if dimension == "_total" {
            result_count = row.get(3);
            continue;
        }
        let value: String = row.get(1);
        let label: String = row.get(2);
        let count: i64 = row.get(3);
        dims.get_mut(&dimension)
            .and_then(Value::as_array_mut)
            .expect("facet dimension is initialized")
            .push(json!({"value":value,"label":label,"count":count}));
    }
    let mut meta = test_release_meta(
        release_id,
        params.profile.as_deref().unwrap_or("official"),
        test_only,
        candidate_only,
    );
    meta["result_count"] = json!(result_count);
    return Json(json!({"data":null,"meta":meta,"dimensions":dims})).into_response();


}

pub async fn get_dev_test_release_export_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<ProfileParams>,
) -> impl IntoResponse {
    if !test_release_auth(&headers, &state) {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "test release database unavailable",
        );
    };
    let Some(release_id) = state.dev_test_release_id.as_deref() else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "test_release_unavailable",
            "test release unavailable",
        );
    };
    let profile = params.profile.as_deref().unwrap_or("official");
    let client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "test release database unavailable",
            );
        }
    };
    let rows=match client.query("SELECT f.facility_id,f.canonical_name,f.country_code,f.city,o.classification_category,source.origin_type,source.source_id,source.name,source.official_url,artifact.retrieved_at FROM uec.release_members m JOIN uec.releases r ON r.release_id=m.release_id JOIN uec.observations o ON o.observation_id=m.observation_id JOIN uec.facilities f ON f.facility_id=m.facility_id JOIN uec.source_records sr ON sr.source_record_id=o.source_record_id JOIN uec.sources source ON source.source_id=sr.source_id JOIN uec.raw_artifacts artifact ON artifact.artifact_id=sr.artifact_id LEFT JOIN uec.publication_review_release_current review ON review.source_record_id=o.source_record_id AND review.release_id=m.release_id WHERE r.release_id=$1 AND r.status='candidate' AND (r.test_only=true OR r.summary->>'candidate_only'='true') AND sr.source_state NOT IN ('rejected','superseded') AND COALESCE(review.privacy_screening_status,'pending')<>'failed' AND COALESCE(review.factual_review_status,'unreviewed')<>'rejected' AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted x WHERE x.source_record_id=o.source_record_id) ORDER BY f.facility_id LIMIT 1001", &[&release_id]).await {Ok(r)=>r,Err(_)=>return v2_error(StatusCode::SERVICE_UNAVAILABLE,"test_release_query_failed","test release unavailable")};
    if rows.len() > 1000 {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "export_too_large",
            "test export exceeds bounded limit",
        );
    }
    let mut writer = csv::Writer::from_writer(Vec::new());
    let _ = writer.write_record([
        "facility_id",
        "canonical_name",
        "country_code",
        "city",
        "category",
        "source_type",
        "provenance_source_id",
        "provenance_source_name",
        "provenance_source_url",
        "provenance_retrieved_at",
        "test_only",
        "environment",
        "release_status",
        "project_approval",
    ]);
    for row in rows {
        let _ = writer.write_record([
            row.get::<_, uuid::Uuid>(0).to_string(),
            csv_safe_value(row.get::<_, Option<String>>(1).unwrap_or_default()),
            csv_safe_value(row.get::<_, String>(2)),
            csv_safe_value(row.get::<_, Option<String>>(3).unwrap_or_default()),
            csv_safe_value(row.get::<_, String>(4)),
            csv_safe_value(row.get::<_, String>(5)),
            csv_safe_value(row.get::<_, String>(6)),
            csv_safe_value(row.get::<_, String>(7)),
            csv_safe_value(row.get::<_, String>(8)),
            csv_safe_value(row.get::<_, chrono::DateTime<chrono::Utc>>(9).to_rfc3339()),
            "true".into(),
            "test-only".into(),
            "candidate".into(),
            "not-approved".into(),
        ]);
    }
    let body = match writer.into_inner() {
        Ok(v) => v,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "export_encoding_failed",
                "test export unavailable",
            );
        }
    };
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", "text/csv; charset=utf-8")
        .header(
            "content-disposition",
            format!("attachment; filename=uec-test-only-{profile}-locations.csv"),
        )
        .header("x-uec-test-release", "true")
        .header("x-uec-release-id", release_id)
        .body(axum::body::Body::from(body))
        .unwrap()
        .into_response()
}

pub(crate) fn constant_time_token_matches(expected: &str, provided: &str) -> bool {
    let mut difference = expected.len() ^ provided.len();
    for (left, right) in expected.bytes().zip(provided.bytes()) {
        difference |= usize::from(left ^ right);
    }
    difference == 0
}

fn is_loopback_host(value: &str) -> bool {
    let Ok(uri) = format!("http://{value}").parse::<axum::http::Uri>() else {
        return false;
    };
    let Some(host) = uri.host() else { return false };
    host == "localhost"
        || host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}

fn preview_request_is_local(headers: &HeaderMap) -> bool {
    let Some(host) = headers
        .get(axum::http::header::HOST)
        .and_then(|value| value.to_str().ok())
    else {
        return false;
    };
    if !is_loopback_host(host) {
        return false;
    }
    headers
        .get(axum::http::header::ORIGIN)
        .map(|origin| {
            origin
                .to_str()
                .ok()
                .and_then(|value| value.parse::<axum::http::Uri>().ok())
                .and_then(|uri| uri.host().map(str::to_owned))
                .is_some_and(|host| is_loopback_host(&host))
        })
        .unwrap_or(true)
}

#[derive(Deserialize)]
pub struct DevPreviewParams {
    pub limit: Option<String>,
}

/// Candidate preview is deliberately separate from `/api/v2`: it is a local
/// operator tool, not a release/profile or project-approval mechanism.
pub async fn get_dev_candidate_preview_handler(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<DevPreviewParams>,
) -> impl IntoResponse {
    let Some(expected_token) = state.dev_preview_token.as_deref() else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "dev_preview_unavailable",
            "candidate preview unavailable",
        );
    };
    if !preview_request_is_local(&headers) {
        return v2_error(
            StatusCode::FORBIDDEN,
            "dev_preview_origin_rejected",
            "candidate preview requires loopback host and origin",
        );
    }
    let Some(provided_token) = headers
        .get(DEV_PREVIEW_TOKEN_HEADER)
        .and_then(|value| value.to_str().ok())
    else {
        return v2_error(
            StatusCode::UNAUTHORIZED,
            "dev_preview_auth_required",
            "candidate preview requires operator authentication",
        );
    };
    if !constant_time_token_matches(expected_token, provided_token) {
        return v2_error(
            StatusCode::UNAUTHORIZED,
            "dev_preview_auth_failed",
            "candidate preview authentication failed",
        );
    }
    let limit = match params.limit.as_deref().unwrap_or("100").parse::<i64>() {
        Ok(value) if (1..=1000).contains(&value) => value,
        _ => {
            return v2_error(
                StatusCode::BAD_REQUEST,
                "invalid_limit",
                "limit must be between 1 and 1000",
            );
        }
    };
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "candidate preview database is not configured",
        );
    };
    let client = match pool.get().await {
        Ok(client) => client,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "candidate preview database unavailable",
            );
        }
    };
    let rows = match client.query(r#"
        SELECT r.release_id, r.status, o.source_record_id, o.facility_id,
               f.canonical_name, f.country_code, f.city, o.classification_category,
               o.coordinate_precision, o.coordinate_review_status,
               ST_Y(g.result::geometry), ST_X(g.result::geometry),
               source.origin_type, source.source_id, source.name, source.official_url,
               artifact.retrieved_at, review.factual_review_status,
               review.privacy_screening_status, review.maintainer_approval
        FROM uec.release_members member
        JOIN uec.releases r ON r.release_id = member.release_id
        JOIN uec.observations o ON o.observation_id = member.observation_id
        JOIN uec.facilities f ON f.facility_id = member.facility_id
        JOIN uec.source_records record ON record.source_record_id = o.source_record_id
        JOIN uec.sources source ON source.source_id = record.source_id
        JOIN uec.raw_artifacts artifact ON artifact.artifact_id = record.artifact_id
        JOIN uec.publication_review_release_current review
          ON review.source_record_id = o.source_record_id AND review.release_id = member.release_id
        JOIN LATERAL (
            SELECT result FROM uec.geocode_results
            WHERE source_record_id = o.source_record_id AND status = 'accepted' AND result IS NOT NULL
            ORDER BY queried_at DESC, geocode_result_id DESC LIMIT 1
        ) g ON true
        WHERE r.status = 'candidate'
          AND member.default_visible = true
          AND record.source_state NOT IN ('rejected', 'superseded')
          AND review.privacy_screening_status = 'passed'
          AND review.factual_review_status <> 'rejected'
          -- An accepted geocoder result is not itself permission to expose a
          -- precise point; candidate preview requires explicit coordinate review.
          AND o.coordinate_review_status = 'approved'
          AND NOT EXISTS (SELECT 1 FROM uec.public_access_restricted restricted WHERE restricted.source_record_id = o.source_record_id)
        ORDER BY r.release_id, o.facility_id
        LIMIT $1
    "#, &[&limit]).await {
        Ok(rows) => rows,
        Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "dev_preview_query_failed", "candidate preview unavailable"),
    };
    let data = rows
        .into_iter()
        .map(|row| {
            json!({
                "candidate_id": row.get::<_, uuid::Uuid>(2),
                "source_record_id": row.get::<_, uuid::Uuid>(2),
                "facility_id": row.get::<_, uuid::Uuid>(3),
                "canonical_name": row.get::<_, Option<String>>(4),
                "country_code": row.get::<_, String>(5),
                "city": row.get::<_, Option<String>>(6),
                "category": row.get::<_, String>(7),
                "display_precision": "exact",
                "latitude": row.get::<_, Option<f64>>(10),
                "longitude": row.get::<_, Option<f64>>(11),
                "coordinate_precision": row.get::<_, Option<String>>(8),
                "coordinate_review_status": row.get::<_, Option<String>>(9),
                "source_type": row.get::<_, String>(12),
                "provenance_source_id": row.get::<_, String>(13),
                "provenance_source_name": row.get::<_, String>(14),
                "provenance_source_url": row.get::<_, String>(15),
                "provenance_retrieved_at": row.get::<_, chrono::DateTime<chrono::Utc>>(16),
                "factual_review_status": row.get::<_, String>(17),
                "privacy_screening_status": row.get::<_, String>(18),
                "project_approval": false,
                "maintainer_approval": row.get::<_, String>(19),
                "suppression_state": "not_currently_restricted",
                "release_id": row.get::<_, String>(0),
                "release_status": row.get::<_, String>(1),
                "preview_label": "Private development candidate — not project-approved or published"
            })
        })
        .collect::<Vec<_>>();
    Json(json!({"api_version":"dev-preview-v1", "data":data, "meta":{"test_only":true,"private_preview":true,"profile":null,"coverage_scope":"candidate_release_only","next_cursor":null}})).into_response()
}

mod location;
use crate::location::*;

pub use location::Location;

const DATA_DIR: Dir = include_dir!("./static_data");

static CACHED_LOCATIONS: Lazy<Result<Vec<LocationResponse>, String>> =
    Lazy::new(|| parse_all_locations().map_err(|e| e.to_string()));

static CACHED_APHIS: Lazy<Result<Vec<AphisReport>, String>> =
    Lazy::new(|| parse_aphis_reports().map_err(|e| e.to_string()));

static CACHED_INSPECTION: Lazy<Result<Vec<InspectionReport>, String>> =
    Lazy::new(|| parse_inspection_reports().map_err(|e| e.to_string()));

pub async fn get_locations_handler(Query(params): Query<LocationParams>) -> impl IntoResponse {
    match CACHED_LOCATIONS.as_ref() {
        Ok(all_locations) => {
            let filtered = if let Some(country) = params.country_code {
                all_locations
                    .iter()
                    .filter(|loc| loc.country == country)
                    .cloned()
                    .collect()
            } else {
                all_locations.clone()
            };
            Json(filtered).into_response()
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to read location data: {}", e),
        )
            .into_response(),
    }
}

const V2_CATEGORIES: &[&str] = &[
    "slaughter",
    "fish_processing",
    "logistics_and_storage",
    "retail_and_prepared_food",
];
const V2_TAXONOMY_PRIMARY_CATEGORIES: &[&str] = &[
    "animal_keeping_and_production",
    "slaughter",
    "processing_and_preparation",
    "research_and_animal_use",
    "other_regulated_premises",
    "unclassified",
];
const V2_COUNTRIES: &[&str] = &["DK"];
const V2_SOURCE_TYPES: &[&str] = &["official", "secondary", "user_submitted"];
const V2_PROFILES: &[&str] = &["official", "secondary", "community"];
const V2_PRECISIONS: &[&str] = &["exact", "city", "source_reported", "approximate", "unmapped"];
const V2_LIFECYCLES: &[&str] = &[
    "active_observed",
    "explicitly_closed",
    "not_seen_recently",
    "status_unknown",
];

pub async fn get_v2_filter_metadata_handler() -> impl IntoResponse {
    Json(json!({"api_version":"v2", "contract_version":"v1", "dimensions": {
        "country_code":{"values":V2_COUNTRIES}, "region":{"values":[],"source":"release_facets"}, "category":{"values":V2_CATEGORIES},
        "source_type":{"values":V2_SOURCE_TYPES}, "profile":{"values":V2_PROFILES,"default":"official"},
        "display_precision":{"values":V2_PRECISIONS}, "lifecycle_status":{"values":V2_LIFECYCLES}
    }, "spatial":{"bbox":["min_lon","min_lat","max_lon","max_lat"],"radius":["latitude","longitude","radius_km"]}, "search":{"parameter":"q","fields":["canonical_name","city","country_code","category","source_name"]}, "pagination":{"limit_max":1000,"cursor":"facility_id"}, "privacy":"Filters operate only on eligible records in the selected promoted release; filters never override suppression or publication review."})).into_response()
}

const PUBLIC_FACETS_CACHE_MAX_ENTRIES: usize = 8;
struct PublicFacetsSnapshot {
    body: Arc<str>,
    // One count per facility category bitmask, so OR filters never double-count.
    category_counts: std::collections::BTreeMap<i64, i64>,
    // Each facility contributes once to its complete country/category signature.
    // This also handles facilities whose eligible observations cross countries.
    country_counts: std::collections::BTreeMap<Vec<(String, i64)>, i64>,
}
#[derive(Default)]
struct PublicFacetsCache {
    entries: HashMap<String, (Arc<PublicFacetsSnapshot>, u64)>,
    clock: u64,
}
impl PublicFacetsCache {
    fn get(&mut self, key: &str) -> Option<Arc<PublicFacetsSnapshot>> {
        self.clock = self.clock.wrapping_add(1);
        let clock = self.clock;
        self.entries.get_mut(key).map(|(body, used)| { *used = clock; body.clone() })
    }
    fn put(&mut self, key: String, body: Arc<str>, category_counts: std::collections::BTreeMap<i64, i64>, country_counts: std::collections::BTreeMap<Vec<(String, i64)>, i64>) {
        self.clock = self.clock.wrapping_add(1);
        self.entries.insert(key, (Arc::new(PublicFacetsSnapshot { body, category_counts, country_counts }), self.clock));
        if self.entries.len() > PUBLIC_FACETS_CACHE_MAX_ENTRIES {
            if let Some(oldest) = self.entries.iter().min_by_key(|(_, (_, used))| *used).map(|(key, _)| key.clone()) {
                self.entries.remove(&oldest);
            }
        }
    }
}
static PUBLIC_FACETS_CACHE: Lazy<StdMutex<PublicFacetsCache>> = Lazy::new(|| StdMutex::new(PublicFacetsCache::default()));
// Acquire before opening a transaction so cold waiters do not occupy pool slots.
static PUBLIC_FACETS_BUILD_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));
fn public_facets_response(body: Arc<str>) -> Response<axum::body::Body> {
    Response::builder()
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .header(axum::http::header::CACHE_CONTROL, "no-store")
        .body(axum::body::Body::from(body.to_string()))
        .expect("facet response is valid")
}

async fn public_facets_cache_identity(
    transaction: &tokio_postgres::Transaction<'_>, release_id: &str, profile: &str, ruleset: &str,
) -> Result<(String, String, i64), Response<axum::body::Body>> {
    let identity = transaction.query_one(
        "SELECT current_database(),inet_server_addr()::text,inet_server_port(),current_user,manifest.manifest_sha256,model.content_sha256,generation.generation,manifest.manifest::text FROM uec.release_manifests manifest JOIN uec.public_discovery_read_models model USING(release_id) CROSS JOIN uec.public_suppression_generation generation WHERE manifest.release_id=$1",
        &[&release_id],
    ).await.map_err(|_| v2_error(StatusCode::SERVICE_UNAVAILABLE, "facets_identity_unavailable", "public facets unavailable"))?;
    let manifest_sha256: String = identity.get(4);
    let generation: i64 = identity.get(6);
    let manifest: Value = serde_json::from_str(&identity.get::<_, String>(7))
        .map_err(|_| v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed"))?;
    // Validate the canonical manifest even on a cache hit, in the caller's snapshot.
    if !manifest.is_object() || format!("{:x}", Sha256::digest(canonical_json(&manifest).as_bytes())) != manifest_sha256 {
        return Err(v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed"));
    }
    let key = format!("{:x}", Sha256::digest(canonical_json(&json!({
        "database": identity.get::<_, String>(0), "server": identity.get::<_, Option<String>>(1),
        "port": identity.get::<_, Option<i32>>(2), "role": identity.get::<_, String>(3),
        "profile": profile, "release_id": release_id, "ruleset": ruleset,
        "manifest": manifest_sha256, "content": identity.get::<_, String>(5),
        "suppression_generation": generation
    })).as_bytes()));
    Ok((key, manifest_sha256, generation))
}

fn public_facility_total(snapshot: &PublicFacetsSnapshot, categories: Option<&[String]>) -> Option<i64> {
    if let Some(categories) = categories {
        let selected = categories.iter().try_fold(0i64, |mask, category| {
            V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == category.as_str())
                .map(|bit| mask | (1i64 << bit))
        })?;
        return snapshot.category_counts.iter().filter(|(mask, _)| **mask & selected != 0)
            .try_fold(0i64, |total, (_, count)| if *count >= 0 { total.checked_add(*count) } else { None });
    }
    let payload: Value = serde_json::from_str(&snapshot.body).ok()?;
    payload.pointer("/dimensions/display_precision")?.as_array()?.iter().try_fold(0i64, |total, row| {
        let count = row.get("count")?.as_i64()?;
        (count >= 0).then_some(())?;
        total.checked_add(count)
    })
}

fn public_country_facility_total(snapshot: &PublicFacetsSnapshot, countries: &str, categories: Option<&[String]>) -> Option<i64> {
    let selected_categories = match categories {
        None => None,
        Some(categories) => Some(categories.iter().try_fold(0i64, |mask, category| {
            V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == category.as_str())
                .map(|bit| mask | (1i64 << bit))
        })?),
    };
    let countries = countries.split(',').collect::<std::collections::BTreeSet<_>>();
    snapshot.country_counts.iter().filter(|(signature, _)| signature.iter().any(|(country, mask)| {
        countries.contains(country.as_str()) && selected_categories.is_none_or(|selected| mask & selected != 0)
    })).try_fold(0i64, |total, (_, count)| if *count >= 0 { total.checked_add(*count) } else { None })
}

pub async fn get_v2_facets_handler(
    State(state): State<ApiState>,
    Query(params): Query<V2LocationParams>,
) -> impl IntoResponse {
    let profile = params.profile.as_deref().unwrap_or("official");
    if !V2_PROFILES.contains(&profile) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    if params
        .category
        .as_deref()
        .is_some_and(|v| !V2_CATEGORIES.contains(&v))
        || params
            .source_type
            .as_deref()
            .is_some_and(|v| !V2_SOURCE_TYPES.contains(&v))
        || params
            .display_precision
            .as_deref()
            .is_some_and(|v| !V2_PRECISIONS.contains(&v))
        || params
            .lifecycle_status
            .as_deref()
            .is_some_and(|v| !V2_LIFECYCLES.contains(&v))
        || params
            .country_code
            .as_deref()
            .is_some_and(|v| v.len() != 2 || !v.chars().all(|c| c.is_ascii_uppercase()))
        || params
            .region
            .as_deref()
            .is_some_and(|v| v.trim().is_empty() || v.len() > 120)
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "filter is invalid",
        );
    }
    let Some(pool) = state.database else {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_not_configured",
            "V2 database is not configured",
        );
    };
    let cacheable = params.facets_are_unfiltered();
    let _build_guard = if cacheable { Some(PUBLIC_FACETS_BUILD_LOCK.lock().await) } else { None };
    let mut client = match pool.get().await {
        Ok(c) => c,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_pool_unavailable",
                "database pool unavailable",
            );
        }
    };
    let transaction = match client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    {
        Ok(transaction) => transaction,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_transaction_unavailable",
                "V2 database transaction unavailable",
            );
        }
    };
    if transaction.batch_execute("SET LOCAL jit = off").await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_unavailable",
            "V2 database transaction unavailable",
        );
    }
    let release = match transaction.query_opt("SELECT r.release_id, r.ruleset_version, r.created_at, (model.release_id IS NOT NULL AND manifest.release_id IS NOT NULL), COALESCE(r.summary->>'candidate_only'='true',false) FROM uec.releases r LEFT JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id LEFT JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 LEFT JOIN uec.public_release_history history ON history.release_id=r.release_id AND history.profile=r.profile WHERE r.test_only IS NOT TRUE AND r.profile=$1 AND ($2::text IS NULL OR r.release_id=$2) AND (r.status='promoted' OR ($2::text IS NOT NULL AND history.release_id IS NOT NULL AND r.status='validated')) ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1", &[&profile, &params.release_id]).await { Ok(row) => row, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_query_failed", "release query failed") };
    let Some(release) = release else {
        return v2_error(
            StatusCode::NOT_FOUND,
            "release_not_found",
            "no promoted eligible release",
        );
    };
    let release_id: String = release.get(0);
    let ruleset_version: String = release.get(1);
    let release_created_at: chrono::DateTime<chrono::Utc> = release.get(2);
    if !release.get::<_, bool>(3) {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "read_model_unavailable",
            "public discovery read model is missing or stale",
        );
    }
    let public_read_model = if release.get::<_, bool>(4) {
        "uec.public_discovery_api_candidate_read_model"
    } else {
        "uec.public_discovery_api_read_model"
    };
    let cache_identity = if cacheable {
        let (key, manifest_sha256, suppression_generation) = match
            public_facets_cache_identity(&transaction, &release_id, profile, &ruleset_version).await {
            Ok(identity) => identity,
            Err(response) => return response,
        };
        let cached = PUBLIC_FACETS_CACHE.lock().expect("facet cache lock is not poisoned").get(&key);
        if let Some(snapshot) = cached {
            if transaction.commit().await.is_err() {
                return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed");
            }
            return public_facets_response(snapshot.body.clone());
        }
        Some((key, manifest_sha256, suppression_generation))
    } else { None };
    let facets_query = if cacheable {
        let category_mask = V2_TAXONOMY_PRIMARY_CATEGORIES.iter().enumerate()
            .map(|(bit, key)| format!("WHEN '{key}' THEN {}", 1i64 << bit)).collect::<Vec<_>>().join(" ");
        format!(r#"
          WITH eligible_observations AS MATERIALIZED (
            SELECT facility_id, observation_id, country_code, classification_category, display_precision,
                   lifecycle_status, provenance_origin_type, city, provenance_source_id, provenance_source_name
            FROM {public_read_model} WHERE release_id=$1
              AND ($2::text IS NULL OR country_code=$2) AND ($3::text IS NULL OR classification_category=$3)
              AND ($4::text IS NULL OR provenance_origin_type=$4) AND ($5::text IS NULL OR display_precision=$5)
              AND ($6::text IS NULL OR lifecycle_status=$6) AND ($7::text IS NULL OR city=$7)
          ), latest_sets AS MATERIALIZED (
            SELECT DISTINCT ON (sets.observation_id) sets.observation_id, sets.assignment_set_id
            FROM eligible_observations candidate
            JOIN uec.observation_taxonomy_assignment_sets sets ON sets.observation_id=candidate.observation_id
            WHERE sets.taxonomy_version='uec-taxonomy-v1'
            ORDER BY sets.observation_id, sets.created_at DESC, sets.assignment_set_id DESC
          ), country_masks AS MATERIALIZED (
            SELECT eligible.facility_id, eligible.country_code,
                   bit_or(CASE assignment.primary_key {category_mask} ELSE 0 END)::bigint AS native_mask
            FROM eligible_observations eligible LEFT JOIN latest_sets sets USING (observation_id)
            LEFT JOIN uec.observation_taxonomy_assignments assignment USING (assignment_set_id)
            GROUP BY eligible.facility_id, eligible.country_code
          ), native_masks AS (
            SELECT facility_id, bit_or(native_mask)::bigint AS native_mask,
                   jsonb_agg(jsonb_build_array(country_code, native_mask) ORDER BY country_code)::text AS country_signature
            FROM country_masks GROUP BY facility_id
          ), public_facilities AS (
            SELECT DISTINCT ON (eligible.facility_id) eligible.*, COALESCE(native_masks.native_mask, 0) AS native_mask,
                   native_masks.country_signature
            FROM eligible_observations eligible LEFT JOIN native_masks USING (facility_id)
            ORDER BY eligible.facility_id, eligible.observation_id
          )
          SELECT country_code, classification_category, display_precision, lifecycle_status, provenance_origin_type,
                 city, count(*)::bigint, provenance_source_id, provenance_source_name, native_mask, country_signature
          FROM public_facilities GROUP BY country_code, classification_category, display_precision, lifecycle_status,
                 provenance_origin_type, city, provenance_source_id, provenance_source_name, native_mask, country_signature
        "#)
    } else {
        format!("SELECT country_code, classification_category, display_precision, lifecycle_status, provenance_origin_type, city, count(*)::bigint, provenance_source_id, provenance_source_name FROM (SELECT DISTINCT ON (facility_id) facility_id, country_code, classification_category, display_precision, lifecycle_status, provenance_origin_type, city, provenance_source_id, provenance_source_name FROM {public_read_model} WHERE release_id=$1 AND ($2::text IS NULL OR country_code=$2) AND ($3::text IS NULL OR classification_category=$3) AND ($4::text IS NULL OR provenance_origin_type=$4) AND ($5::text IS NULL OR display_precision=$5) AND ($6::text IS NULL OR lifecycle_status=$6) AND ($7::text IS NULL OR city=$7) ORDER BY facility_id, observation_id) public_facilities GROUP BY country_code, classification_category, display_precision, lifecycle_status, provenance_origin_type, city, provenance_source_id, provenance_source_name")
    };
    let rows = match transaction.query(&facets_query, &[&release_id, &params.country_code, &params.category, &params.source_type, &params.display_precision, &params.lifecycle_status, &params.region]).await { Ok(rows) => rows, Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "facets_query_failed", "public facets unavailable") };
    let mut category_counts = std::collections::BTreeMap::new();
    let mut country_counts = std::collections::BTreeMap::new();
    if cacheable {
        for row in &rows {
            let count = row.get::<_, i64>(6);
            *category_counts.entry(row.get::<_, i64>(9)).or_insert(0i64) += count;
            let signature: Vec<(String, i64)> = match serde_json::from_str(row.get::<_, String>(10).as_str()) {
                Ok(signature) => signature,
                Err(_) => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "facets_query_failed", "public facets unavailable"),
            };
            *country_counts.entry(signature).or_insert(0i64) += count;
        }
    }
    let mut dimensions = serde_json::Map::new();
    for (name, column) in [
        ("country_code", 0),
        ("category", 1),
        ("display_precision", 2),
        ("lifecycle_status", 3),
        ("source_type", 4),
        ("region", 5),
    ] {
        let mut counts = std::collections::BTreeMap::<String, usize>::new();
        for row in &rows {
            let value = if column == 5 {
                row.get::<_, Option<String>>(column)
            } else {
                Some(row.get::<_, String>(column))
            };
            if let Some(value) = value {
                *counts.entry(value).or_default() += row.get::<_, i64>(6) as usize;
            }
        }
        dimensions.insert(
            name.into(),
            json!(
                counts
                    .into_iter()
                    .take(if name == "country_code" { 249 } else { 20 })
                    .map(|(value, count)| json!({"value":value,"count":count}))
                    .collect::<Vec<_>>()
            ),
        );
    }
    let mut sources = std::collections::BTreeMap::<String, (String, usize)>::new();
    for row in &rows {
        let id = row.get::<_, String>(7);
        let entry = sources.entry(id).or_insert((row.get::<_, String>(8), 0));
        entry.1 += row.get::<_, i64>(6) as usize;
    }
    dimensions.insert("source_id".into(), json!(sources.into_iter().map(|(value, (label, count))| json!({"value":value,"label":label,"count":count})).collect::<Vec<_>>()));
    if cacheable {
        // Use the same DISTINCT facility representatives as the main totals.
        // Separate precision queries can select different observations.
        let mut mapped_countries = std::collections::BTreeMap::<String, i64>::new();
        for row in &rows {
            let precision: String = row.get(2);
            if matches!(precision.as_str(), "exact" | "source_reported" | "approximate") {
                *mapped_countries.entry(row.get(0)).or_default() += row.get::<_, i64>(6);
            }
        }
        // Presence promises completeness; never publish a truncated union.
        if mapped_countries.len() <= 249 {
            dimensions.insert("mapped_country_code".into(), json!(mapped_countries.into_iter()
                .map(|(value, count)| json!({"value":value,"count":count})).collect::<Vec<_>>()));
        }
    }
    if transaction.commit().await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_failed",
            "V2 database transaction failed",
        );
    }
    let mut payload = json!({"api_version":"v2", "meta":{"profile":profile,"release_id":release_id,"ruleset_version":ruleset_version,"release_created_at":release_created_at,"coverage_scope":"selected_promoted_release_public_facilities","count_semantics":"Counts are eligible public facility projection rows after current suppression; they are not story-wide or animal counts.","filters":{"country_code":params.country_code,"region":params.region,"category":params.category,"source_type":params.source_type,"display_precision":params.display_precision,"lifecycle_status":params.lifecycle_status}}, "dimensions":dimensions});
    if let Some((_, digest, generation)) = &cache_identity {
        payload["meta"]["manifest_sha256"] = json!(digest);
        payload["meta"]["suppression_generation"] = json!(generation);
    }
    let body: Arc<str> = Arc::from(payload.to_string());
    if let Some((key, _, _)) = cache_identity {
        PUBLIC_FACETS_CACHE.lock().expect("facet cache lock is not poisoned").put(key, body.clone(), category_counts, country_counts);
    }
    public_facets_response(body)
}

#[derive(Default, Deserialize)]
pub struct V2LocationParams {
    pub country_code: Option<String>,
    /// Comma-separated public provenance source IDs; OR within this dimension.
    pub source_id: Option<String>,
    pub region: Option<String>,
    /// ISO 3166-2 code for a U.S. state or the District of Columbia.
    pub us_state: Option<String>,
    pub category: Option<String>,
    /// Comma-separated taxonomy primaries; multiple values use OR semantics.
    pub category_keys: Option<String>,
    pub source_type: Option<String>,
    pub profile: Option<String>,
    /// Pin every page of a discovery query to the manifest release currently displayed.
    pub release_id: Option<String>,
    pub display_precision: Option<String>,
    pub lifecycle_status: Option<String>,
    pub q: Option<String>,
    pub min_lon: Option<String>,
    pub min_lat: Option<String>,
    pub max_lon: Option<String>,
    pub max_lat: Option<String>,
    pub radius_km: Option<String>,
    pub latitude: Option<String>,
    pub longitude: Option<String>,
    pub limit: Option<String>,
    pub offset: Option<String>,
    pub cursor: Option<String>,
    pub include_map_matches: Option<bool>,
    /// Opt-in relevance/typo matching; omitted preserves the literal API contract.
    pub search_mode: Option<String>,
    /// A progressive first page may omit its total; map/matches remains exact.
    pub include_total: Option<bool>,
    /// Text search pages may leave the exact total to the matching map request.
    pub defer_total: Option<bool>,
    pub include_match_detail: Option<bool>,
    pub slaughter_volume: Option<String>,
    pub processing_volume: Option<String>,
    pub slaughter_species: Option<String>,
}

impl V2LocationParams {
    fn facets_are_unfiltered(&self) -> bool {
        self.category_keys.is_none() && self.filters_except_taxonomy_are_unfiltered()
    }
    fn filters_except_taxonomy_are_unfiltered(&self) -> bool {
        self.country_code.is_none() && self.filters_except_taxonomy_and_country_are_unfiltered()
    }
    fn filters_except_taxonomy_and_country_are_unfiltered(&self) -> bool {
        self.slaughter_volume.is_none() && self.processing_volume.is_none() && self.slaughter_species.is_none()
            && self.source_id.is_none() && self.region.is_none() && self.us_state.is_none()
            && self.category.is_none() && self.source_type.is_none()
            && self.display_precision.is_none() && self.lifecycle_status.is_none() && self.q.is_none()
            && self.min_lon.is_none() && self.min_lat.is_none() && self.max_lon.is_none() && self.max_lat.is_none()
            && self.radius_km.is_none() && self.latitude.is_none() && self.longitude.is_none()
    }
}

// These keys represent positive FSIS directory flags. Generic slaughter
// markers cannot establish an individual animal group.
fn fsis_filter_values(params: &V2LocationParams) -> Result<Option<Value>, &'static str> {
    let species: &[&str] = match params.slaughter_species.as_deref() {
        None => &[],
        Some("cattle") => &["cattle", "cattle_slaughter", "beef_cow_slaughter", "dairy_cow_slaughter", "bull_slaughter", "steer_slaughter", "heifer_slaughter", "calf_slaughter", "veal_calf_slaughter"],
        Some("pigs") => &["pigs", "swine", "hogs", "swine_slaughter", "hog_slaughter", "sow_slaughter"],
        Some("chickens") => &["chicken", "chickens", "chicken_slaughter", "young_chicken_slaughter", "mature_chicken_slaughter"],
        Some("turkeys") => &["turkey", "turkeys", "turkey_slaughter", "young_turkey_slaughter", "mature_turkey_slaughter"],
        Some("ducks") => &["duck", "ducks", "duck_slaughter"],
        Some("sheep") => &["sheep", "lamb", "sheep_slaughter", "lamb_slaughter"],
        Some("goats") => &["goat", "goats", "goat_slaughter"],
        _ => return Err("slaughter_species is unsupported"),
    };
    for volume in [&params.slaughter_volume, &params.processing_volume] {
        if volume.as_deref().is_some_and(|value| !matches!(value, "1" | "2" | "3" | "4" | "5")) {
            return Err("volume filters must use a band from 1 to 5");
        }
    }
    if params.slaughter_volume.is_none() && params.processing_volume.is_none() && species.is_empty() {
        return Ok(None);
    }
    Ok(Some(json!({"slaughter_volume_category": params.slaughter_volume,
        "processing_volume_category": params.processing_volume, "species": species})))
}

// All casts operate on allowlisted projection fields. Scope the classification
// and volume bands to FSIS, whose codebook defines their meaning.
const FSIS_FILTER_SQL: &str = r#"
    fsis.provenance_source_id = 'us.fsis'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_each_text($22::text::jsonb - 'species') requested(field,band)
      WHERE band IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(fsis.public_detail->'source_volume_categories','[]'::jsonb)) value
        WHERE COALESCE(value->'provenance'->>'source_field',value->>'provenance')=requested.field
          AND btrim(value->>'code') ~ ('^' || band || '([.]0+)?$')
      )
    )
    AND (jsonb_array_length($22::text::jsonb->'species')=0 OR EXISTS (
      SELECT 1 FROM jsonb_each_text(COALESCE(fsis.public_detail->'species_slaughtered','{}'::jsonb)) flag(field,value)
      WHERE ($22::text::jsonb->'species') ? flag.field AND lower(btrim(flag.value)) IN ('yes','y','true','1')
    ))
"#;

/// Query shape for the authenticated, configured candidate release only.
/// Private acquisition/activity filters remain distinct from public provenance
/// selectors on V2LocationParams.
#[derive(Deserialize)]
pub struct DevTestReleaseLocationParams {
    country_code: Option<String>,
    category: Option<String>,
    profile: Option<String>,
    q: Option<String>,
    source_id: Option<String>,
    activity: Option<String>,
    limit: Option<String>,
    offset: Option<String>,
    cursor: Option<String>,
}

#[derive(Serialize)]
pub struct V2Location {
    pub facility_id: uuid::Uuid,
    pub canonical_name: Option<String>,
    pub country_code: String,
    pub city: Option<String>,
    pub category: String,
    pub taxonomy_display_category: String,
    pub taxonomy_primary_categories: Vec<String>,
    pub taxonomy_leaf_activities: Value,
    pub taxonomy_assignments: Value,
    pub publication_profile: String,
    pub factual_review_status: String,
    pub privacy_screening_status: String,
    pub project_approval: String,
    pub reviewer_role: Option<String>,
    pub publication_warning: Option<String>,
    pub display_precision: String,
    pub geometry_provenance: Value,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub first_observed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub last_observed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub observation_count: Option<i32>,
    pub lifecycle_status: String,
    pub source_type: String,
    pub source_rights_status: String,
    pub provenance_source: Option<String>,
    pub release_id: String,
    pub release_ruleset_version: String,
    pub provenance_source_id: String,
    pub provenance_source_name: String,
    pub provenance_source_url: String,
    pub provenance_retrieved_at: chrono::DateTime<chrono::Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search_match: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search_match_detail: Option<Value>,
}

fn v2_public_legacy_search_predicate(row: &str, search_parameter: &str) -> String {
    format!(r#"(lower(concat_ws(' ', {row}.canonical_name, {row}.city, {row}.country_code,
                                {row}.classification_category, {row}.provenance_source_name))
                  LIKE '%' || lower({search_parameter}) || '%' ESCAPE '\'
                OR {row}.observation_id IN (SELECT observation_id FROM legacy_assignments))"#)
}

fn v2_public_legacy_search_ctes(search_parameter: &str) -> String {
    format!(r#"
        legacy_rows AS MATERIALIZED (
          SELECT legacy.facility_id, legacy.observation_id, legacy.canonical_name, legacy.city, legacy.country_code,
                 legacy.classification_category, legacy.provenance_source_name
          FROM uec.public_discovery_read_model_rows legacy
          WHERE legacy.release_id = $1 AND legacy.public_search_text = ''
            AND ($2::text IS NULL OR legacy.country_code = ANY(string_to_array($2, ',')))
        ),
        legacy_assignments AS MATERIALIZED (
          SELECT DISTINCT sets.observation_id
          FROM (SELECT DISTINCT observation_id FROM legacy_rows) legacy
          JOIN uec.observation_taxonomy_assignment_sets sets USING (observation_id)
          JOIN uec.observation_taxonomy_assignments assignment USING (assignment_set_id)
          WHERE sets.taxonomy_version = 'uec-taxonomy-v1'
            AND lower(concat_ws(' ', assignment.leaf_label, assignment.source_code,
                                assignment.source_label, assignment.source_code_reference,
                                assignment.source_label_reference))
                LIKE '%' || lower({search_parameter}) || '%' ESCAPE '\'
            AND NOT EXISTS (
              SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
              WHERE newer.observation_id = sets.observation_id
                AND newer.taxonomy_version = sets.taxonomy_version
                AND (newer.created_at, newer.assignment_set_id) > (sets.created_at, sets.assignment_set_id)
            )
        )"#)
}

fn v2_public_search_matches_cte(search_parameter: &str) -> String {
    let legacy_ctes = v2_public_legacy_search_ctes(search_parameter);
    let legacy_predicate = v2_public_legacy_search_predicate("legacy", search_parameter);
    format!(r#"{legacy_ctes},
        search_matches AS MATERIALIZED (
          SELECT stored.facility_id, stored.observation_id
          FROM uec.public_discovery_read_model_rows stored
          WHERE stored.release_id = $1
            AND ($2::text IS NULL OR stored.country_code = ANY(string_to_array($2, ',')))
            AND stored.public_search_text <> ''
            AND stored.public_search_text ILIKE '%' || {search_parameter} || '%' ESCAPE '\'
          UNION ALL
          SELECT legacy.facility_id, legacy.observation_id
          FROM legacy_rows legacy
          WHERE {legacy_predicate}
        )"#)
}

/// Select radius candidates through the stored geography index, then let the
/// caller recheck every candidate against the live public view and geometry.
fn v2_public_radius_matches_cte(radius: &str, longitude: &str, latitude: &str, search: &str) -> String {
    format!(r#"spatial_matches AS MATERIALIZED (
        SELECT stored.facility_id, stored.observation_id
        FROM uec.public_discovery_read_model_rows stored
        WHERE stored.release_id = $1 AND {search}::text IS NULL
          AND ST_DWithin(stored.display_location,
              ST_SetSRID(ST_Point({longitude}, {latitude}),4326)::geography,
              {radius}::double precision * 1000)
    )"#)
}

/// Planar bounds select stored candidates before evaluating the live gates.
/// Keep this geometry-based: geography envelopes change large-area semantics.
fn v2_public_bbox_matches_cte(bounds: [&str; 4], search: &str) -> String {
    let [min_lon, min_lat, max_lon, max_lat] = bounds;
    format!(r#"bbox_matches AS MATERIALIZED (
        SELECT stored.facility_id, stored.observation_id
        FROM uec.public_discovery_read_model_rows stored
        WHERE stored.release_id=$1 AND {search}::text IS NULL
          AND ST_Intersects(stored.display_location::geometry,
              ST_MakeEnvelope({min_lon}, {min_lat}, {max_lon}, {max_lat}, 4326))
    )"#)
}

/// Start native category browsing from indexed current assignments. These are
/// candidates only; the caller still checks the live public view per observation.
fn v2_public_taxonomy_matches_cte(category_keys: &str, search: &str, source: &str, bounds: [&str; 4]) -> String {
    let [min_lon, min_lat, max_lon, max_lat] = bounds;
    format!(r#"taxonomy_matches AS MATERIALIZED (
        SELECT DISTINCT stored.facility_id, stored.observation_id
        FROM uec.observation_taxonomy_assignments assignment
        JOIN uec.observation_taxonomy_assignment_sets sets ON sets.assignment_set_id=assignment.assignment_set_id
        JOIN uec.public_discovery_read_model_rows stored ON stored.observation_id=sets.observation_id
        WHERE stored.release_id=$1 AND {search}::text IS NULL AND sets.taxonomy_version='uec-taxonomy-v1'
          AND ({source}::text IS NULL OR stored.provenance_source_id=ANY(string_to_array({source}, ',')))
          AND ({min_lon}::double precision IS NULL OR ST_Intersects(stored.display_location::geometry,
              ST_MakeEnvelope({min_lon}, {min_lat}, {max_lon}, {max_lat}, 4326)))
          AND assignment.primary_key=ANY({category_keys}::text[])
          AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
              WHERE newer.observation_id=sets.observation_id AND newer.taxonomy_version=sets.taxonomy_version
                AND (newer.created_at,newer.assignment_set_id)>(sets.created_at,sets.assignment_set_id))
    )"#)
}

pub async fn get_v2_locations_handler(
    State(state): State<ApiState>,
    Query(params): Query<V2LocationParams>,
) -> impl IntoResponse {
    get_v2_locations_response(state, params, false).await
}

/// An all-matches ID mask for the public map, using the list's eligible snapshot
/// and predicates. The map never needs to crawl paginated facility records.
pub async fn get_v2_map_matches_handler(
    State(state): State<ApiState>,
    Query(params): Query<V2LocationParams>,
) -> impl IntoResponse {
    match params.release_id.as_deref() {
        None => return v2_error(StatusCode::BAD_REQUEST, "release_id_required", "release_id is required"),
        Some(id) if !valid_public_release_id(id) => return v2_error(StatusCode::BAD_REQUEST, "invalid_release_id", "release_id is invalid"),
        _ => {}
    }
    if params.limit.is_some() || params.offset.is_some() || params.cursor.is_some() {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_pagination", "map matches are not paginated");
    }
    if params.defer_total.is_some() {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_defer_total", "map matches always include the exact total");
    }
    if params.include_total.is_some() {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_include_total", "map matches always include the exact total");
    }
    if params.include_match_detail.is_some() {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_include_match_detail", "map matches return IDs only");
    }
    get_v2_locations_response(state, params, true).await
}

static PUBLIC_DISCOVERY_LIMITER: Lazy<tokio::sync::Semaphore> =
    Lazy::new(|| tokio::sync::Semaphore::new(2));
const INLINE_MAP_MATCH_LIMIT: i64 = 4_096;

fn public_map_matches_body(profile: &str, release_id: &str, manifest_sha256: &str, generation: i64, total_count: i64, facility_ids: Vec<uuid::Uuid>) -> Value {
    json!({
        "api_version": "v2", "data": {"facility_ids": facility_ids},
        "meta": {"profile": profile, "release_id": release_id,
            "manifest_sha256": manifest_sha256, "suppression_generation": generation,
            "total_count": total_count, "mapped_count": facility_ids.len()}
    })
}

// Generalized 1:110m Natural Earth boundaries, v5.1.2. Accept a known code
// only. Never build spatial SQL from client-provided geometry.
static PUBLIC_US_STATES: Lazy<Value> = Lazy::new(|| serde_json::from_str(
    include_str!("../frontend/src/features/placeSearch/usStates.json")
).expect("bundled Natural Earth state boundaries"));

fn usable_public_search(query: &str) -> bool {
    let letters: String = query.chars().filter(|ch| !matches!(ch, '\u{0300}'..='\u{036f}')).collect();
    letters.split(|ch: char| !ch.is_alphanumeric()).any(|word| word.chars().count() >= 3)
        || query.split(|ch: char| !matches!(ch, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}'))
            .any(|word| word.chars().count() >= 2)
}

fn discovery_query_error(error: tokio_postgres::Error) -> Response<axum::body::Body> {
    let sqlstate = error.as_db_error().map(|error| error.code().code());
    println!("{}", json!({"event":"public_discovery_query_error","sqlstate":sqlstate}));
    if sqlstate == Some("57014") {
        return v2_error(StatusCode::SERVICE_UNAVAILABLE, "search_timed_out", "Search took too long. Try a more specific search.");
    }
    v2_error(StatusCode::INTERNAL_SERVER_ERROR, "location_query_failed", "V2 location query failed")
}

async fn get_v2_locations_response(
    state: ApiState,
    params: V2LocationParams,
    map_matches: bool,
) -> Response<axum::body::Body> {
    let fsis_filters = match fsis_filter_values(&params) {
        Ok(filters) => filters,
        Err(message) => return v2_error(StatusCode::BAD_REQUEST, "invalid_fsis_filter", message),
    };
    let fsis_filter_parameter = fsis_filters.as_ref().map(Value::to_string);
    if params
        .profile
        .as_deref()
        .is_some_and(|v| !V2_PROFILES.contains(&v))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    if params
        .display_precision
        .as_deref()
        .is_some_and(|v| v.split(',').count() > 6 || v.split(',').any(|value| !V2_PRECISIONS.contains(&value)))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_display_precision",
            "display_precision is unsupported",
        );
    }
    if params
        .lifecycle_status
        .as_deref()
        .is_some_and(|v| !V2_LIFECYCLES.contains(&v))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_lifecycle_status",
            "lifecycle_status is unsupported",
        );
    }
    if params
        .category
        .as_deref()
        .is_some_and(|v| !V2_CATEGORIES.contains(&v))
        || params
            .country_code
            .as_deref()
            .is_some_and(|v| v.split(',').count() > 32 || v.split(',').any(|value| value.len() != 2 || !value.chars().all(|c| c.is_ascii_uppercase())))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "filter is invalid",
        );
    }
    if params
        .source_type
        .as_deref()
        .is_some_and(|v| !V2_SOURCE_TYPES.contains(&v))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_source_type",
            "source_type is unsupported",
        );
    }
    if params.source_id.as_deref().is_some_and(|value| value.split(',').count() > 32 || value.split(',').any(|id| id.is_empty() || id.len() > 160 || !id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')))) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_source_id", "source_id is invalid");
    }
    let category_keys = match params.category_keys.as_deref() {
        None => None,
        Some(value) => {
            let mut keys = value.split(',').map(str::to_owned).collect::<Vec<_>>();
            keys.sort();
            keys.dedup();
            if keys.len() > V2_TAXONOMY_PRIMARY_CATEGORIES.len()
                || keys.iter().any(|key| !V2_TAXONOMY_PRIMARY_CATEGORIES.contains(&key.as_str()))
            {
                return v2_error(StatusCode::BAD_REQUEST, "invalid_category_keys", "category_keys contains an unsupported taxonomy category");
            }
            Some(keys)
        }
    };
    if params
        .region
        .as_deref()
        .is_some_and(|v| v.trim().is_empty() || v.len() > 120)
        || params
            .q
            .as_deref()
            .is_some_and(|v| v.trim().is_empty() || v.len() > 120)
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "region and q must be non-empty and at most 120 characters",
        );
    }
    if params.q.as_deref().is_some_and(|value| !usable_public_search(value)) {
        return v2_error(StatusCode::BAD_REQUEST, "search_too_short", "Enter at least three letters or numbers in a row, or two Han characters.");
    }
    let search_mode = params.search_mode.as_deref().unwrap_or("literal");
    if !["literal", "words", "fuzzy"].contains(&search_mode) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_search_mode", "search_mode must be literal, words or fuzzy");
    }
    let ranked_search = search_mode != "literal" && params.q.is_some();
    let defer_total = !map_matches && params.include_total.map(|include| !include).unwrap_or_else(||
        params.defer_total == Some(true) && params.q.as_deref().is_some_and(|query| uuid::Uuid::parse_str(query.trim()).is_err()));
    if ranked_search && params.q.as_deref().is_some_and(|query|
        query.split(|ch: char| !ch.is_alphanumeric()).filter(|word| !word.is_empty()).count() > 16) {
        return v2_error(StatusCode::BAD_REQUEST, "invalid_filter", "Use at most sixteen search words.");
    }
    let state_geometry = match params.us_state.as_deref() {
        None => None,
        Some(code) => match PUBLIC_US_STATES.as_array().and_then(|states| states.iter().find(|state| state["code"] == code)) {
            Some(state) => Some(state["geometry"].to_string()),
            None => return v2_error(StatusCode::BAD_REQUEST, "invalid_us_state", "us_state is unsupported"),
        },
    };
    let record_id_search = params.q.as_deref().and_then(|value| uuid::Uuid::parse_str(value.trim()).ok());
    // UUID searches use the release/facility index. Only the legacy mode needs
    // LIKE escaping; ranked queries are normalized into literal words in SQL.
    let search_text = if let Some(record_id) = record_id_search {
        Some(record_id.to_string())
    } else {
        params.q.as_deref().map(|value| {
            if ranked_search { value.trim().to_owned() }
            else { value.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_") }
        })
    };
    let parse_coordinate = |value: &Option<String>, name: &'static str, min: f64, max: f64| {
        value
            .as_deref()
            .map(str::parse::<f64>)
            .transpose()
            .map_err(|_| (name, "must be a number"))
            .and_then(|value| {
                if value.is_some_and(|number| !number.is_finite() || number < min || number > max) {
                    Err((name, "is outside the supported range"))
                } else {
                    Ok(value)
                }
            })
    };
    let min_lon = match parse_coordinate(&params.min_lon, "min_lon", -180.0, 180.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let min_lat = match parse_coordinate(&params.min_lat, "min_lat", -90.0, 90.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let max_lon = match parse_coordinate(&params.max_lon, "max_lon", -180.0, 180.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let max_lat = match parse_coordinate(&params.max_lat, "max_lat", -90.0, 90.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let radius_km = match parse_coordinate(&params.radius_km, "radius_km", 0.001, 5000.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let latitude = match parse_coordinate(&params.latitude, "latitude", -90.0, 90.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let longitude = match parse_coordinate(&params.longitude, "longitude", -180.0, 180.0) {
        Ok(v) => v,
        Err((_, message)) => {
            return v2_error(StatusCode::BAD_REQUEST, "invalid_spatial_query", message);
        }
    };
    let bbox_values = [min_lon, min_lat, max_lon, max_lat];
    let bbox_present = bbox_values.iter().any(Option::is_some);
    if bbox_present && bbox_values.iter().any(Option::is_none) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_spatial_query",
            "bounding box requires min_lon, min_lat, max_lon, and max_lat",
        );
    }
    if bbox_present && !(min_lon.unwrap() < max_lon.unwrap() && min_lat.unwrap() < max_lat.unwrap())
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_spatial_query",
            "bounding box minimums must be less than maximums",
        );
    }
    let radius_present = radius_km.is_some() || latitude.is_some() || longitude.is_some();
    if radius_present && (radius_km.is_none() || latitude.is_none() || longitude.is_none()) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_spatial_query",
            "radius queries require radius_km, latitude, and longitude",
        );
    }
    if bbox_present && radius_present {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_spatial_query",
            "bounding box and radius cannot be combined",
        );
    }
    if params
        .profile
        .as_deref()
        .is_some_and(|v| !V2_PROFILES.contains(&v))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    let limit = match params.limit.as_deref().map(str::parse::<i64>).transpose() {
        Ok(value) => value.unwrap_or(100).clamp(1, 1000),
        Err(_) => {
            return v2_error(
                StatusCode::BAD_REQUEST,
                "invalid_limit",
                "limit must be an integer",
            );
        }
    };
    let offset = match params.offset.as_deref().map(str::parse::<i64>).transpose() {
        Ok(value) => value.unwrap_or(0).clamp(0, 1_000_000),
        Err(_) => {
            return v2_error(
                StatusCode::BAD_REQUEST,
                "invalid_offset",
                "offset must be an integer",
            );
        }
    };
    if params.cursor.is_some() && params.offset.is_some() {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_pagination",
            "cursor and offset cannot be combined",
        );
    }
    let cursor = match params
        .cursor
        .as_deref()
        .filter(|_| !ranked_search)
        .map(uuid::Uuid::parse_str)
        .transpose()
    {
        Ok(cursor) => cursor,
        Err(_) => {
            return v2_error(
                StatusCode::BAD_REQUEST,
                "invalid_cursor",
                "cursor must be a facility UUID",
            );
        }
    };
    let effective_offset = if params.cursor.is_some() { 0 } else { offset };
    let filtered_discovery = !params.facets_are_unfiltered() || map_matches;
    let queue_start = Instant::now();
    let _discovery_permit = if filtered_discovery {
        // Superseded requests and the map projection can briefly occupy both
        // slots. Limit both the number of queries and the wait for a slot.
        match tokio::time::timeout(Duration::from_secs(2), PUBLIC_DISCOVERY_LIMITER.acquire()).await {
            Ok(Ok(permit)) => Some(permit),
            _ => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "search_busy", "Search is busy. Try again shortly."),
        }
    } else {
        None
    };
    let pool_start = Instant::now();
    let mut client = match state.database.as_ref() {
        Some(pool) => match pool.get().await {
            Ok(client) => client,
            Err(_) => {
                return v2_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "database_pool_unavailable",
                    "database pool unavailable",
                );
            }
        },
        None => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_not_configured",
                "V2 database is not configured",
            );
        }
    };
    let setup_start = Instant::now();
    let search_timing = |query_start: Instant| {
        format!("queue;dur={}, pool;dur={}, db_setup;dur={}, db_query;dur={}",
            (pool_start - queue_start).as_millis(),
            (setup_start - pool_start).as_millis(),
            (query_start - setup_start).as_millis(),
            query_start.elapsed().as_millis())
    };
    let transaction = match client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    {
        Ok(transaction) => transaction,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_transaction_unavailable",
                "V2 database transaction unavailable",
            );
        }
    };
    let settings = if filtered_discovery {
        "SET LOCAL jit = off; SET LOCAL statement_timeout = '12s'; SET LOCAL pg_trgm.word_similarity_threshold = 0.5"
    } else {
        "SET LOCAL jit = off"
    };
    if transaction.batch_execute(settings).await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_unavailable",
            "V2 database transaction unavailable",
        );
    }
    let requested_profile = params.profile.as_deref().unwrap_or("official");
    let inline_matches = !map_matches && !defer_total && params.include_map_matches == Some(true)
        && requested_profile == "official" && cursor.is_none() && effective_offset == 0
        && (search_text.is_some() || state_geometry.is_some() || radius_km.is_some() || min_lon.is_some() || fsis_filters.is_some());
    let read_map_identity = map_matches || inline_matches || ranked_search;
    let release = transaction.query_opt(r#"
        SELECT r.release_id, r.ruleset_version, r.created_at, r.profile,
               (model.release_id IS NOT NULL AND manifest.release_id IS NOT NULL),
               COALESCE(r.summary->>'candidate_only'='true',false),
               CASE WHEN $3 THEN manifest.manifest::text END,
               CASE WHEN $3 THEN manifest.manifest_sha256 END,
               CASE WHEN $3 THEN (SELECT generation FROM uec.public_suppression_generation) END
        FROM uec.releases r
        LEFT JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id
        LEFT JOIN uec.release_manifests manifest
          ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256
        LEFT JOIN uec.public_release_history history ON history.release_id=r.release_id AND history.profile=r.profile
        WHERE r.test_only IS NOT TRUE AND r.profile = $1
          AND ($2::text IS NULL OR r.release_id = $2)
          AND (r.status='promoted' OR ($2::text IS NOT NULL AND history.release_id IS NOT NULL AND r.status='validated'))
        ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1
    "#, &[&requested_profile, &params.release_id, &read_map_identity]).await;
    let release = match release {
        Ok(release) => release,
        Err(_) => {
            return v2_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "release_query_failed",
                "V2 release query failed",
            );
        }
    };
    let Some(release) = release else {
        let _ = transaction.commit().await;
        if params.release_id.is_some() {
            return v2_error(StatusCode::GONE, "release_unavailable", "displayed release is no longer eligible");
        }
        return Json(serde_json::json!({"data": [], "api_version": "v2", "meta": {"release_id": null, "profile": requested_profile, "coverage_note": "No promoted release is currently available."}})).into_response();
    };
    let promoted_release_id: String = release.get(0);
    let promoted_ruleset: String = release.get(1);
    let promoted_created_at: chrono::DateTime<chrono::Utc> = release.get(2);
    let promoted_profile: String = release.get(3);
    if !release.get::<_, bool>(4) {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "read_model_unavailable",
            "public discovery read model is missing or stale",
        );
    }
    let public_read_model = if release.get::<_, bool>(5) {
        "uec.public_discovery_api_candidate_read_model"
    } else {
        "uec.public_discovery_api_read_model"
    };
    let map_identity = if read_map_identity {
        let manifest = release.get::<_, Option<String>>(6)
            .and_then(|value| serde_json::from_str::<Value>(&value).ok());
        let sha = release.get::<_, Option<String>>(7);
        let generation = release.get::<_, Option<i64>>(8);
        match (manifest, sha, generation) {
            (Some(manifest), Some(sha), Some(generation))
                if format!("{:x}", Sha256::digest(canonical_json(&manifest).as_bytes())) == sha => Some((sha, generation)),
            (_, None, _) | (_, _, None) if map_matches || ranked_search => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_unavailable", "public map identity unavailable"),
            _ if map_matches || ranked_search => return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_invalid", "release manifest integrity check failed"),
            _ => None,
        }
    } else {
        None
    };
    let search_fingerprint = if ranked_search {
        Some(public_search::fingerprint(&json!({
            "version":1,"release":promoted_release_id,"profile":promoted_profile,
            "identity":map_identity,"mode":search_mode,"q":search_text,
            "country":params.country_code,"source":params.source_id,"region":params.region,
            "category":params.category,"categories":category_keys,"precision":params.display_precision,
            "lifecycle":params.lifecycle_status,"source_type":params.source_type,"state":params.us_state,
            "bounds":[min_lon,min_lat,max_lon,max_lat],"radius":radius_km,"longitude":longitude,"latitude":latitude,
            "fsis":fsis_filters,
        })))
    } else { None };
    let ranked_cursor = match (params.cursor.as_deref(), search_fingerprint.as_deref()) {
        (Some(value), Some(fingerprint)) => match public_search::parse_cursor(value, fingerprint) {
            Some(cursor) => Some(cursor),
            None => return v2_error(StatusCode::BAD_REQUEST, "invalid_cursor", "search cursor does not match this query and public snapshot"),
        },
        _ => None,
    };
    // Keep the total scoped to exactly the same eligible release and filters
    // as the page. It is deliberately not the size of a client-loaded page.
    let query_limit = limit + 1;
    let taxonomy_filters_requested = category_keys.is_some();
    let state_boundary_sql = "SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($21::text), 4326))";
    let (candidate_cte, matches_relation) = if record_id_search.is_some() {
        (r#"record_matches AS MATERIALIZED (
          SELECT stored.facility_id, stored.observation_id, 5000 AS search_rank
          FROM uec.public_discovery_read_model_rows stored
          WHERE stored.release_id = $1 AND stored.facility_id = $8::text::uuid
        )"#.to_owned(), "record_matches")
    } else if search_text.is_some() {
        (if ranked_search { public_search::matches_cte("$8", search_mode == "fuzzy") }
         else { v2_public_search_matches_cte("$8") }, "search_matches")
    } else if fsis_filters.is_some() {
        (format!(r#"fsis_matches AS MATERIALIZED (
            SELECT fsis.facility_id, fsis.observation_id FROM uec.public_discovery_read_model_rows fsis
            WHERE fsis.release_id=$1 AND $8::text IS NULL AND {FSIS_FILTER_SQL}
        )"#), "fsis_matches")
    } else if state_geometry.is_some() {
        (format!(r#"state_matches AS MATERIALIZED (
          SELECT stored.facility_id, stored.observation_id
          FROM uec.public_discovery_read_model_rows stored
          WHERE stored.release_id=$1 AND stored.country_code='US' AND $8::text IS NULL
            AND stored.display_precision <> 'unmapped'
            AND ST_Covers(({state_boundary_sql}), stored.display_location::geometry)
        )"#), "state_matches")
    } else if bbox_present {
        (v2_public_bbox_matches_cte(["$9", "$10", "$11", "$12"], "$8"), "bbox_matches")
    } else if radius_km.is_some() {
        (v2_public_radius_matches_cte("$13", "$14", "$15", "$8"), "spatial_matches")
    } else if taxonomy_filters_requested {
        (v2_public_taxonomy_matches_cte("$20", "$8", "$19", ["$9", "$10", "$11", "$12"]), "taxonomy_matches")
    } else if params.country_code.is_some() {
        (r#"country_matches AS MATERIALIZED (
          SELECT stored.facility_id, stored.observation_id
          FROM uec.public_discovery_read_model_rows stored
          WHERE stored.release_id=$1 AND $8::text IS NULL
            AND stored.country_code=ANY(string_to_array($2, ','))
        )"#.to_owned(), "country_matches")
    } else {
        (String::new(), "")
    };
    // The boundary is fixed for the entire request. Use public display
    // geometry only, so an unmapped or suppressed record cannot match by
    // way of any hidden address or coordinate.
    let state_filter = format!(r#"AND ($21::text IS NULL OR (history.country_code = 'US'
        AND history.display_precision <> 'unmapped'
        AND ST_Covers(({state_boundary_sql}), history.display_location::geometry)))"#);
    // Apply taxonomy before DISTINCT ON for both the map and the list.
    // Filtering only the chosen observation afterwards could
    // miss a facility whose other eligible observation matches the category.
    let taxonomy_filter = r#"AND ($20::text[] IS NULL OR EXISTS (
            SELECT 1 FROM uec.observation_taxonomy_assignment_sets sets
            JOIN uec.observation_taxonomy_assignments assignment ON assignment.assignment_set_id=sets.assignment_set_id
            WHERE sets.observation_id=history.observation_id AND sets.taxonomy_version='uec-taxonomy-v1'
              AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
                WHERE newer.observation_id=sets.observation_id AND newer.taxonomy_version=sets.taxonomy_version
                  AND (newer.created_at,newer.assignment_set_id)>(sets.created_at,sets.assignment_set_id))
              AND assignment.primary_key = ANY($20::text[])))"#;
    // Viewport boxes are planar longitude/latitude bounds. Casting a global
    // envelope to geography can be invalid or select the opposite hemisphere.
    let fsis_predicate = if matches_relation == "fsis_matches" { String::new() } else {
        format!(r#"AND ($22::text IS NULL OR EXISTS (
            SELECT 1 FROM uec.public_discovery_read_model_rows fsis
            WHERE fsis.release_id=$1 AND fsis.facility_id=history.facility_id
              AND fsis.observation_id=history.observation_id AND {FSIS_FILTER_SQL}
        ))"#)
    };
    let discovery_predicates = format!(r#"
          WHERE ($19::text IS NULL OR history.provenance_source_id = ANY(string_to_array($19, ',')))
            AND ($2::text IS NULL OR history.country_code = ANY(string_to_array($2, ',')))
            AND ($3::text IS NULL OR history.city = $3)
            AND ($4::text IS NULL OR history.classification_category = $4)
            AND ($5::text IS NULL OR history.display_precision = ANY(string_to_array($5, ',')))
            AND ($6::text IS NULL OR history.lifecycle_status = $6)
            AND ($7::text IS NULL OR history.provenance_origin_type = $7)
            AND ($9::double precision IS NULL OR ST_Intersects(history.display_location::geometry, ST_MakeEnvelope($9, $10, $11, $12, 4326)))
            AND ($13::double precision IS NULL OR ST_DWithin(history.display_location, ST_SetSRID(ST_Point($14, $15), 4326)::geography, $13 * 1000))
            {state_filter}
            {taxonomy_filter}
            {fsis_predicate}
    "#);
    let ranked_column = if ranked_search { ", matches.search_rank" } else { "" };
    let ranked_eligibility = if ranked_search { "AND matches.search_rank > 0" } else { "" };
    let observation_order = if ranked_search { "history.facility_id, matches.search_rank DESC, history.observation_id" }
        else { "history.facility_id, history.observation_id" };
    let filtered_ctes = if !candidate_cte.is_empty() {
        format!(r#"
        {candidate_cte}, filtered AS MATERIALIZED (
          SELECT DISTINCT ON (history.facility_id) history.facility_id, history.observation_id,
                 (history.display_location IS NOT NULL AND history.display_precision <> 'unmapped') AS mapped{ranked_column}
          FROM {matches_relation} matches
          JOIN LATERAL (
            SELECT candidate.facility_id, candidate.observation_id, candidate.provenance_source_id,
                   candidate.country_code, candidate.city, candidate.classification_category,
                   candidate.display_precision, candidate.lifecycle_status,
                   candidate.provenance_origin_type, candidate.display_location
            FROM {public_read_model} AS candidate
            WHERE candidate.release_id = $1
              AND candidate.facility_id = matches.facility_id
              AND candidate.observation_id = matches.observation_id
            LIMIT 1
          ) AS history ON TRUE
          {discovery_predicates}
          {ranked_eligibility}
          ORDER BY {observation_order}
        )"#)
    } else {
        format!(r#"filtered AS MATERIALIZED (
          SELECT DISTINCT ON (history.facility_id) history.facility_id, history.observation_id,
                 (history.display_location IS NOT NULL AND history.display_precision <> 'unmapped') AS mapped
          FROM {public_read_model} AS history
          {discovery_predicates}
            AND history.release_id = $1 AND $8::text IS NULL
          ORDER BY history.facility_id, history.observation_id
        )"#)
    };
    if map_matches {
        let Some((manifest_sha256, generation)) = map_identity else {
            return v2_error(StatusCode::SERVICE_UNAVAILABLE, "release_manifest_unavailable", "public map identity unavailable");
        };
        // The list reserves parameters 16..18 for pagination. The ID projection
        // has none; compact those slots without duplicating filter SQL.
        let matches_ctes = filtered_ctes.replace("$19", "$16").replace("$20", "$17").replace("$21", "$18").replace("$22", "$19");
        let query_start = Instant::now();
        let row = match transaction.query_one(&format!(r#"
            WITH {matches_ctes}
            SELECT (SELECT count(*)::bigint FROM filtered),
                   ARRAY(SELECT facility_id FROM filtered WHERE mapped ORDER BY facility_id LIMIT $20)
        "#), &[&promoted_release_id, &params.country_code, &params.region, &params.category,
            &params.display_precision, &params.lifecycle_status, &params.source_type, &search_text,
            &min_lon, &min_lat, &max_lon, &max_lat, &radius_km, &longitude, &latitude,
            &params.source_id, &category_keys, &state_geometry, &fsis_filter_parameter, &(PUBLIC_MAP_FEED_MAX_FEATURES + 1)]).await {
            Ok(row) => row,
            Err(error) => return discovery_query_error(error),
        };
        let timing = search_timing(query_start);
        let total_count: i64 = row.get(0);
        let facility_ids: Vec<uuid::Uuid> = row.get(1);
        if facility_ids.len() as i64 > PUBLIC_MAP_FEED_MAX_FEATURES {
            return v2_error(StatusCode::PAYLOAD_TOO_LARGE, "map_feed_too_large", "public map matches exceed the feature limit");
        }
        if transaction.commit().await.is_err() {
            return v2_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_failed", "V2 database transaction failed");
        }
        let mut body = public_map_matches_body(
            &promoted_profile, &promoted_release_id, &manifest_sha256, generation, total_count, facility_ids,
        );
        if ranked_search { body["meta"]["search_mode"] = json!(search_mode); }
        return ([("cache-control", "no-store"), ("server-timing", timing.as_str())], Json(body)).into_response();
    }
    // Global counts and category unions come from the same live-eligible snapshot.
    // Additional filters and identity misses retain the exact-count path below.
    let cached_total = if params.filters_except_taxonomy_and_country_are_unfiltered() {
        let (key, _, _) = match public_facets_cache_identity(
            &transaction, &promoted_release_id, &promoted_profile, &promoted_ruleset,
        ).await {
            Ok(identity) => identity,
            Err(response) => return response,
        };
        let snapshot = PUBLIC_FACETS_CACHE.lock().expect("facet cache lock is not poisoned").get(&key);
        snapshot.as_deref().and_then(|snapshot| match params.country_code.as_deref() {
            Some(countries) => public_country_facility_total(snapshot, countries, category_keys.as_deref()),
            None => public_facility_total(snapshot, category_keys.as_deref()),
        })
    } else { None };
    let ranked_page_column = if ranked_search { ", search_rank" } else { "" };
    let page_order = if ranked_search { "search_rank DESC, facility_id" } else { "facility_id" };
    let rank_boundary = ranked_cursor.map(|cursor| format!(
        "AND (search_rank < {} OR (search_rank = {} AND facility_id > '{}'::uuid))",
        cursor.rank, cursor.rank, cursor.facility_id,
    )).unwrap_or_default();
    let count_query = if defer_total { "SELECT NULL::bigint AS total_count" }
        else { "SELECT count(*)::bigint AS total_count FROM filtered" };
    let page_ctes = if ranked_search && defer_total {
        // Sort the indexed, public-field candidates before probing live gates.
        // OFFSET 0 retains this ordered subquery: LIMIT can stop eligibility
        // work after the requested page, instead of screening every match.
        // For each facility use its best eligible observation, including when
        // a higher-ranked observation was restricted or failed another filter.
        format!(r#"{candidate_cte}, eligible_total AS (SELECT NULL::bigint AS total_count),
        page AS (
          SELECT matches.facility_id, winner.observation_id, matches.search_rank
          FROM (
            SELECT facility_id, observation_id, search_rank FROM {matches_relation}
            WHERE search_rank>0 AND ($16::uuid IS NULL OR facility_id>$16)
              {rank_boundary}
            ORDER BY search_rank DESC, facility_id, observation_id OFFSET 0
          ) matches
          JOIN LATERAL (
            SELECT other.observation_id
            FROM {matches_relation} other
            JOIN LATERAL (
              SELECT candidate.facility_id, candidate.provenance_source_id, candidate.country_code, candidate.city,
                     candidate.classification_category, candidate.display_precision, candidate.lifecycle_status,
                     candidate.provenance_origin_type, candidate.display_location, candidate.observation_id
              FROM {public_read_model} candidate
              WHERE candidate.release_id=$1 AND candidate.facility_id=other.facility_id
                AND candidate.observation_id=other.observation_id LIMIT 1
            ) history ON TRUE
            {discovery_predicates}
              AND other.facility_id=matches.facility_id AND other.search_rank>0
            ORDER BY other.search_rank DESC, other.observation_id LIMIT 1
          ) winner ON winner.observation_id=matches.observation_id
          ORDER BY matches.search_rank DESC, matches.facility_id LIMIT $17 OFFSET $18
        )"#)
    } else if defer_total && search_text.is_some() && record_id_search.is_none() {
        let legacy_ctes = v2_public_legacy_search_ctes("$8");
        let legacy_predicate = v2_public_legacy_search_predicate("stored", "$8");
        // Let the ordered release index drive broad pages so LIMIT can stop
        // the live eligibility checks once enough distinct facilities pass.
        format!(r#"{legacy_ctes},
        eligible_total AS (SELECT NULL::bigint AS total_count),
        page AS (
          SELECT DISTINCT ON (stored.facility_id) stored.facility_id, stored.observation_id
          FROM uec.public_discovery_read_model_rows stored
          JOIN LATERAL (
            SELECT candidate.facility_id, candidate.provenance_source_id, candidate.country_code, candidate.city,
                   candidate.classification_category, candidate.display_precision, candidate.lifecycle_status,
                   candidate.provenance_origin_type, candidate.display_location, candidate.observation_id
            FROM {public_read_model} candidate
            WHERE candidate.release_id = $1
              AND candidate.facility_id = stored.facility_id
              AND candidate.observation_id = stored.observation_id
            LIMIT 1
          ) history ON TRUE
          {discovery_predicates}
            AND stored.release_id = $1
            AND ($16::uuid IS NULL OR stored.facility_id > $16)
            AND ($2::text IS NULL OR stored.country_code = ANY(string_to_array($2, ',')))
            AND ((stored.public_search_text <> '' AND stored.public_search_text ILIKE '%' || $8 || '%' ESCAPE '\')
                 OR (stored.public_search_text = '' AND {legacy_predicate}))
          ORDER BY stored.facility_id, stored.observation_id LIMIT $17 OFFSET $18
        )"#)
    } else if let Some(total) = cached_total {
        let cached_taxonomy_filter = taxonomy_filter.replace("history.observation_id", "stored.observation_id").replace("$20", "$5");
        format!(r#"
        eligible_total AS MATERIALIZED (
          SELECT {total}::bigint AS total_count
        ), page AS (
          SELECT DISTINCT ON (stored.facility_id) stored.facility_id, stored.observation_id
          FROM uec.public_discovery_read_model_rows stored
          JOIN LATERAL (
            SELECT 1 FROM {public_read_model} eligible
            WHERE eligible.release_id = stored.release_id
              AND eligible.facility_id = stored.facility_id
              AND eligible.observation_id = stored.observation_id
            LIMIT 1
          ) live ON TRUE
          WHERE stored.release_id = $1 AND {total} > 0
            AND ($2::uuid IS NULL OR stored.facility_id > $2)
            AND ($6::text IS NULL OR stored.country_code = ANY(string_to_array($6, ',')))
            {cached_taxonomy_filter}
          ORDER BY stored.facility_id, stored.observation_id LIMIT $3 OFFSET $4
        )"#)
    } else {
        format!(r#"{filtered_ctes}, eligible_total AS MATERIALIZED (
          {count_query}
        ), page AS (
          SELECT facility_id, observation_id{ranked_page_column}
          FROM filtered
          WHERE ($16::uuid IS NULL OR facility_id > $16)
          {rank_boundary}
          ORDER BY {page_order} LIMIT $17 OFFSET $18
        )"#)
    };
    // Send the bounded mask once, on the first row (including an empty page).
    let inline_projection = if inline_matches && map_identity.is_some() {
        format!(r#", CASE WHEN page.total_count <= {INLINE_MAP_MATCH_LIMIT}
            AND page.facility_id IS NOT DISTINCT FROM (SELECT facility_id FROM page ORDER BY facility_id LIMIT 1)
          THEN ARRAY(SELECT facility_id FROM filtered WHERE mapped ORDER BY facility_id)
          ELSE NULL::uuid[] END"#)
    } else {
        String::new()
    };
    let rank_projection = if ranked_search { "page.search_rank" } else { "0::integer" };
    let include_match_detail = ranked_search && params.include_match_detail == Some(true);
    let (match_detail_projection, match_detail_join) = if include_match_detail {
        (", match_detail.detail::text", public_search::MATCH_DETAIL_JOIN)
    } else { ("", "") };
    let result_order = if ranked_search { "page.search_rank DESC, history.facility_id, history.observation_id" }
        else { "history.facility_id, history.observation_id" };
    // Both paths enrich only the live-eligible, stable page.
    let list_query = format!(r#"
        WITH {page_ctes}, page_with_total AS (
          SELECT page.facility_id, page.observation_id, total.total_count{ranked_page_column}
          FROM eligible_total AS total
          LEFT JOIN page ON TRUE
        )
        SELECT history.facility_id, history.canonical_name, history.country_code, history.city, history.classification_category, history.display_precision,
               history.factual_review_status, history.privacy_screening_status, history.maintainer_approval, history.reviewer_role,
               ST_Y(history.display_location::geometry), ST_X(history.display_location::geometry),
               history.first_observed_at, history.last_observed_at, history.observation_count, history.lifecycle_status,
               history.provenance_origin_type, history.release_id, history.release_ruleset_version,
               history.provenance_source_id, history.provenance_source_name, history.provenance_source_url, history.provenance_retrieved_at,
               history.source_rights_status,
               COALESCE(taxonomy.display_category, 'unclassified'),
               COALESCE(taxonomy.primary_categories, ARRAY['unclassified']::text[]),
               COALESCE(taxonomy.leaf_activities, '[]'::jsonb)::text,
               COALESCE(taxonomy.assignments, '[]'::jsonb)::text,
               history.geometry_provenance::text,
               page.total_count{inline_projection}, {rank_projection}{match_detail_projection}
        FROM page_with_total AS page
        LEFT JOIN LATERAL (
          SELECT eligible.*
          FROM {public_read_model} AS eligible
          WHERE eligible.release_id = $1
            AND eligible.facility_id = page.facility_id
            AND eligible.observation_id = page.observation_id
          LIMIT 1
        ) AS history ON TRUE
        LEFT JOIN LATERAL (
          SELECT min(s.display_category) AS display_category,
                 array_agg(DISTINCT a.primary_key ORDER BY a.primary_key) FILTER (WHERE a.primary_key IS NOT NULL) AS primary_categories,
                 COALESCE(jsonb_agg(DISTINCT jsonb_build_object('key', a.leaf_key, 'label', a.leaf_label)) FILTER (WHERE a.leaf_key IS NOT NULL AND a.leaf_label IS NOT NULL AND a.mapping_method IN ('direct','derived') AND a.mapping_status IN ('mapped','partial')), '[]'::jsonb) AS leaf_activities,
                 COALESCE(jsonb_agg(DISTINCT jsonb_build_object('primary_key',a.primary_key,'leaf_key',a.leaf_key,'leaf_label',a.leaf_label,'source_code_reference',a.source_code_reference,'source_label_reference',a.source_label_reference,'source_code',a.source_code,'source_label',a.source_label,'method',a.mapping_method,'status',a.mapping_status,'taxonomy_version',s.taxonomy_version,'crosswalk_version',s.crosswalk_version,'ruleset_version',s.ruleset_version)) FILTER (WHERE a.assignment_set_id IS NOT NULL), '[]'::jsonb) AS assignments
          FROM uec.observation_taxonomy_assignment_sets s
          LEFT JOIN uec.observation_taxonomy_assignments a ON a.assignment_set_id=s.assignment_set_id
          WHERE s.observation_id=history.observation_id AND s.taxonomy_version='uec-taxonomy-v1'
            AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer WHERE newer.observation_id=s.observation_id AND newer.taxonomy_version=s.taxonomy_version AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
        ) taxonomy ON TRUE
        {match_detail_join}
        ORDER BY {result_order}
    "#);
    let query_start = Instant::now();
    let result = if cached_total.is_some() {
        transaction.query(&list_query, &[&promoted_release_id, &cursor, &query_limit, &effective_offset, &category_keys, &params.country_code]).await
    } else {
        transaction.query(&list_query, &[&promoted_release_id, &params.country_code, &params.region, &params.category, &params.display_precision, &params.lifecycle_status, &params.source_type, &search_text, &min_lon, &min_lat, &max_lon, &max_lat, &radius_km, &longitude, &latitude, &cursor, &query_limit, &effective_offset, &params.source_id, &category_keys, &state_geometry, &fsis_filter_parameter]).await
    };
    let rows = match result {
        Ok(rows) => rows,
        Err(error) => return discovery_query_error(error),
    };
    let timing = filtered_discovery.then(|| search_timing(query_start));
    let total_count = rows.first().and_then(|row| row.get::<_, Option<i64>>(29));
    let inline_mask = if inline_projection.is_empty() {
        None
    } else {
        rows.first().and_then(|row| row.get::<_, Option<Vec<uuid::Uuid>>>(30))
    };
    let rank_index = if inline_projection.is_empty() { 30 } else { 31 };
    let last_rank = rows.iter().filter(|row| row.get::<_, Option<uuid::Uuid>>(0).is_some())
        .take(limit as usize).last().map(|row| row.get::<_, Option<i32>>(rank_index).unwrap_or(0));
    let has_next = rows.iter().filter(|row| row.get::<_, Option<uuid::Uuid>>(0).is_some()).count() as i64 > limit;
    let data = rows
        .into_iter()
        .filter(|row| row.get::<_, Option<uuid::Uuid>>(0).is_some())
        .take(limit as usize)
        .map(|row| V2Location {
            facility_id: row.get(0),
            canonical_name: row.get(1),
            country_code: row.get(2),
            city: row.get(3),
            category: row.get(4),
            taxonomy_display_category: row.get(24),
            taxonomy_primary_categories: row.get(25),
            taxonomy_leaf_activities: serde_json::from_str(row.get::<_, String>(26).as_str()).unwrap_or_else(|_| json!([])),
            taxonomy_assignments: serde_json::from_str(row.get::<_, String>(27).as_str()).unwrap_or_else(|_| json!([])),
            factual_review_status: row.get(6),
            privacy_screening_status: row.get(7),
            project_approval: row.get(8),
            reviewer_role: row.get(9),
            publication_warning: if promoted_profile == "community"
                && row.get::<_, String>(6) == "unreviewed"
            {
                Some(UNREVIEWED_COMMUNITY_WARNING.into())
            } else {
                None
            },
            publication_profile: promoted_profile.clone(),
            display_precision: row.get(5),
            geometry_provenance: serde_json::from_str(row.get::<_, String>(28).as_str()).unwrap_or_else(|_| json!({"origin":"unmapped"})),
            latitude: row.get(10),
            longitude: row.get(11),
            first_observed_at: row.get(12),
            last_observed_at: row.get(13),
            observation_count: row.get(14),
            lifecycle_status: row.get(15),
            source_type: row.get(16),
            source_rights_status: row.get(23),
            release_id: row.get(17),
            release_ruleset_version: row.get(18),
            provenance_source_id: row.get(19),
            provenance_source: row.get(20),
            provenance_source_name: row.get(20),
            provenance_source_url: row.get(21),
            provenance_retrieved_at: row.get(22),
            search_match: ranked_search.then(|| public_search::match_kind(row.get(rank_index)).to_owned()),
            search_match_detail: if include_match_detail {
                row.get::<_, Option<String>>(rank_index + 1).and_then(|value| serde_json::from_str(&value).ok())
            } else { None },
        })
        .collect::<Vec<_>>();
    let next_cursor = if has_next {
        data.last().map(|row| match search_fingerprint.as_deref() {
            Some(fingerprint) => public_search::cursor_text(public_search::Cursor {
                rank: last_rank.unwrap_or(0), facility_id: row.facility_id,
            }, fingerprint),
            None => row.facility_id.to_string(),
        })
    } else {
        None
    };
    let mut metadata = serde_json::json!({
        "release_id": promoted_release_id,
        "ruleset_version": promoted_ruleset,
        "data_product_version": "uec-public-data-product-v1",
        "schema_version": "uec-location-projection-v1",
        "release_created_at": promoted_created_at,
        "profile": promoted_profile,
        "next_cursor": next_cursor,
        "coverage_note": "Results are eligible public facility projection rows from the selected promoted release after current suppression; they are not story-wide or animal counts.",
        "coverage_scope": "selected_promoted_release_public_facilities",
        "count_semantics": "Each row represents a public facility projection, not an animal count.",
        "query": {"q": params.q, "filters": {"country_code": params.country_code, "region": params.region, "us_state": params.us_state, "category": params.category, "source_type": params.source_type, "display_precision": params.display_precision, "lifecycle_status": params.lifecycle_status}}
    });
    if let Some(total) = total_count { metadata["total_count"] = json!(total); }
    if ranked_search || defer_total {
        metadata["count_state"] = json!(if total_count.is_some() { "exact" } else { "deferred" });
    }
    if ranked_search {
        metadata["search_mode"] = json!(search_mode);
        if let Some((manifest_sha256, generation)) = map_identity.as_ref() {
            metadata["manifest_sha256"] = json!(manifest_sha256);
            metadata["suppression_generation"] = json!(generation);
        }
    }
    if let (Some(total_count), Some(facility_ids), Some((manifest_sha256, generation))) = (total_count, inline_mask, map_identity) {
        metadata["map_matches"] = public_map_matches_body(
            &promoted_profile, &promoted_release_id, &manifest_sha256, generation, total_count, facility_ids,
        );
    }
    if transaction.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            "V2 database transaction failed",
        )
            .into_response();
    }
    let body = Json(serde_json::json!({"data": data, "api_version": "v2", "meta": metadata}));
    let mut response = body.into_response();
    if inline_matches || ranked_search || defer_total {
        response.headers_mut().insert(axum::http::header::CACHE_CONTROL, axum::http::HeaderValue::from_static("no-store"));
    }
    if let Some(timing) = timing.and_then(|value| axum::http::HeaderValue::from_str(&value).ok()) {
        response.headers_mut().insert("server-timing", timing);
    }
    response
}

pub async fn get_v2_location_detail_handler(
    State(state): State<ApiState>,
    Path(facility_id): Path<uuid::Uuid>,
    Query(params): Query<ProfileParams>,
) -> impl IntoResponse {
    let mut client = match state.database.as_ref() {
        Some(pool) => match pool.get().await {
            Ok(client) => client,
            Err(_) => {
                return v2_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "database_pool_unavailable",
                    "database pool unavailable",
                );
            }
        },
        None => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_not_configured",
                "V2 database is not configured",
            );
        }
    };
    let transaction = match client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    {
        Ok(transaction) => transaction,
        Err(_) => {
            return v2_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "database_transaction_unavailable",
                "V2 database transaction unavailable",
            );
        }
    };
    if transaction.batch_execute("SET LOCAL jit = off").await.is_err() {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "database_transaction_unavailable",
            "V2 database transaction unavailable",
        );
    }
    let requested_profile = params.profile.as_deref().unwrap_or("official");
    if !["official", "secondary", "community"].contains(&requested_profile) {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_profile",
            "profile is unsupported",
        );
    }
    let release = match transaction.query_opt("SELECT r.release_id, r.ruleset_version, r.created_at, r.profile, (model.release_id IS NOT NULL AND manifest.release_id IS NOT NULL) FROM uec.releases r LEFT JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id LEFT JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 LEFT JOIN uec.public_release_history history ON history.release_id=r.release_id AND history.profile=r.profile WHERE r.test_only IS NOT TRUE AND r.profile = $1 AND ($2::text IS NULL OR r.release_id=$2) AND (r.status='promoted' OR ($2::text IS NOT NULL AND history.release_id IS NOT NULL AND r.status='validated')) ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1", &[&requested_profile, &params.release_id]).await {
        Ok(release) => release,
        Err(_) => return v2_error(StatusCode::INTERNAL_SERVER_ERROR, "release_query_failed", "V2 release query failed"),
    };
    let Some(release) = release else {
        let _ = transaction.commit().await;
        if params.release_id.is_some() {
            return v2_error(StatusCode::GONE, "release_unavailable", "displayed release is no longer eligible");
        }
        return v2_error(
            StatusCode::NOT_FOUND,
            "location_not_found",
            "location not found",
        );
    };
    let release_id: String = release.get(0);
    let ruleset: String = release.get(1);
    let created_at: chrono::DateTime<chrono::Utc> = release.get(2);
    let profile: String = release.get(3);
    if !release.get::<_, bool>(4) {
        return v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "read_model_unavailable",
            "public discovery read model is missing or stale",
        );
    }
    let row = match transaction.query_opt(r#"
        SELECT history.facility_id, history.canonical_name, history.country_code, history.city, history.classification_category, history.display_precision,
               history.factual_review_status, history.privacy_screening_status, history.maintainer_approval, history.reviewer_role,
               ST_Y(history.display_location::geometry), ST_X(history.display_location::geometry),
               history.first_observed_at, history.last_observed_at, history.observation_count, history.lifecycle_status,
               history.provenance_origin_type, history.release_id, history.release_ruleset_version,
               history.provenance_source_id, history.provenance_source_name, history.provenance_source_url, history.provenance_retrieved_at,
               history.source_rights_status,
               COALESCE(taxonomy.display_category, 'unclassified'),
               COALESCE(taxonomy.primary_categories, ARRAY['unclassified']::text[]),
               COALESCE(taxonomy.leaf_activities, '[]'::jsonb)::text,
               COALESCE(taxonomy.assignments, '[]'::jsonb)::text,
               history.geometry_provenance::text,
               stored.public_detail::text
        FROM uec.public_discovery_api_read_model AS history
        JOIN uec.public_discovery_read_model_rows stored
          ON stored.release_id=history.release_id AND stored.facility_id=history.facility_id AND stored.observation_id=history.observation_id
        LEFT JOIN LATERAL (
          SELECT min(s.display_category) AS display_category,
                 array_agg(DISTINCT a.primary_key ORDER BY a.primary_key) FILTER (WHERE a.primary_key IS NOT NULL) AS primary_categories,
                 COALESCE(jsonb_agg(DISTINCT jsonb_build_object('key', a.leaf_key, 'label', a.leaf_label)) FILTER (WHERE a.leaf_key IS NOT NULL AND a.leaf_label IS NOT NULL AND a.mapping_method IN ('direct','derived') AND a.mapping_status IN ('mapped','partial')), '[]'::jsonb) AS leaf_activities,
                 COALESCE(jsonb_agg(DISTINCT jsonb_build_object('primary_key',a.primary_key,'leaf_key',a.leaf_key,'leaf_label',a.leaf_label,'source_code_reference',a.source_code_reference,'source_label_reference',a.source_label_reference,'source_code',a.source_code,'source_label',a.source_label,'method',a.mapping_method,'status',a.mapping_status,'taxonomy_version',s.taxonomy_version,'crosswalk_version',s.crosswalk_version,'ruleset_version',s.ruleset_version)) FILTER (WHERE a.assignment_set_id IS NOT NULL), '[]'::jsonb) AS assignments
          FROM uec.public_discovery_api_read_model eligible
          JOIN uec.observation_taxonomy_assignment_sets s ON s.observation_id=eligible.observation_id AND s.taxonomy_version='uec-taxonomy-v1'
            AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer WHERE newer.observation_id=s.observation_id AND newer.taxonomy_version=s.taxonomy_version AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
          LEFT JOIN uec.observation_taxonomy_assignments a ON a.assignment_set_id=s.assignment_set_id
          WHERE eligible.release_id=history.release_id AND eligible.facility_id=history.facility_id AND eligible.observation_id=history.observation_id
        ) taxonomy ON TRUE
         WHERE history.facility_id = $1 AND history.release_id = $2
         ORDER BY history.observation_id
         LIMIT 1
    "#, &[&facility_id, &release_id]).await {
        Ok(row) => row,
        Err(_) => return v2_error(StatusCode::INTERNAL_SERVER_ERROR, "location_query_failed", "V2 location query failed"),
    };
    let Some(row) = row else {
        let _ = transaction.commit().await;
        return v2_error(
            StatusCode::NOT_FOUND,
            "location_not_found",
            "location not found",
        );
    };
    let item = V2Location {
        facility_id: row.get(0),
        canonical_name: row.get(1),
        country_code: row.get(2),
        city: row.get(3),
        category: row.get(4),
        taxonomy_display_category: row.get(24),
        taxonomy_primary_categories: row.get(25),
        taxonomy_leaf_activities: serde_json::from_str(row.get::<_, String>(26).as_str()).unwrap_or_else(|_| json!([])),
        taxonomy_assignments: serde_json::from_str(row.get::<_, String>(27).as_str()).unwrap_or_else(|_| json!([])),
        factual_review_status: row.get(6),
        privacy_screening_status: row.get(7),
        project_approval: row.get(8),
        reviewer_role: row.get(9),
        publication_warning: if profile == "community" && row.get::<_, String>(6) == "unreviewed" {
            Some(UNREVIEWED_COMMUNITY_WARNING.into())
        } else {
            None
        },
        publication_profile: profile.clone(),
        display_precision: row.get(5),
        geometry_provenance: serde_json::from_str(row.get::<_, String>(28).as_str()).unwrap_or_else(|_| json!({"origin":"unmapped"})),
        latitude: row.get(10),
        longitude: row.get(11),
        first_observed_at: row.get(12),
        last_observed_at: row.get(13),
        observation_count: row.get(14),
        lifecycle_status: row.get(15),
        source_type: row.get(16),
        source_rights_status: row.get(23),
        release_id: row.get(17),
        release_ruleset_version: row.get(18),
        provenance_source_id: row.get(19),
        provenance_source: row.get(20),
        provenance_source_name: row.get(20),
        provenance_source_url: row.get(21),
        provenance_retrieved_at: row.get(22),
        search_match: None,
        search_match_detail: None,
    };
    if transaction.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            "V2 database transaction failed",
        )
            .into_response();
    }
    let mut data = serde_json::to_value(item).unwrap_or_else(|_| json!({}));
    if let (Some(target), Ok(mut detail)) = (data.as_object_mut(), serde_json::from_str::<serde_json::Map<String, Value>>(row.get::<_, String>(29).as_str())) {
        // Detail is a release-built allowlist.  Do not add raw/source fields here.
        let ranges = fsis_source_volume_ranges(row.get::<_, String>(19).as_str(), &Value::Object(detail.clone()));
        if !ranges.is_empty() {
            detail.insert("derived_source_volume_ranges".into(), json!(ranges));
        }
        target.extend(detail);
    }
    Json(serde_json::json!({"data": data, "api_version": "v2", "meta": {"release_id": release_id, "ruleset_version": ruleset, "data_product_version": "uec-public-data-product-v1", "schema_version": "uec-location-projection-v1", "release_created_at": created_at, "profile": profile, "coverage_scope": "selected_promoted_release_public_facilities", "count_semantics": "This record is a public facility projection, not an animal count."}})).into_response()
}

#[derive(Deserialize)]
pub struct ProfileParams {
    pub profile: Option<String>,
    pub release_id: Option<String>,
}

#[derive(Deserialize)]
pub struct ReleaseCatalogParams {
    pub profile: Option<String>,
}

#[derive(Deserialize)]
pub struct V2ExportParams {
    pub profile: Option<String>,
    /// Pin a historical download to a release that actually crossed promotion.
    pub release_id: Option<String>,
    pub country_code: Option<String>,
    pub source_id: Option<String>,
    /// HEAD availability checks stop after the first eligible export row.
    pub availability: Option<bool>,
    /// Supplying a limit opts into a deterministic first page, including when
    /// the selected release has more rows than the legacy export cap.
    pub limit: Option<String>,
}

#[cfg(test)]
mod v2_api_tests {
    use super::*;
    use axum::{
        Router,
        body::Body,
        http::{Request, StatusCode},
    };
    use tokio_postgres::NoTls;
    use tower::ServiceExt;

    #[test]
    fn map_feed_serialization_preserves_both_wire_formats() {
        let features = [json!({"type":"Feature","id":"synthetic-1","geometry":{"type":"Point","coordinates":[0.0,1.0]},"properties":{"weight":1}})];
        let meta = json!({"feature_count":1,"public_record_count":2,"unmapped_count":1});
        let streamed = encode_map_feed(GeoJsonMapFeed { features: MapFeedSequence(features.iter()), kind: "FeatureCollection" }, &meta).unwrap();
        let expected = json!({"api_version":"v2","data":{"type":"FeatureCollection","features":features},"meta":meta});
        assert_eq!(streamed, expected.to_string().into_bytes());
        let rows = [json!(["synthetic-1",0.0,1.0,0,0,[0],0,"ZZ"])];
        let dictionaries = json!({"source_ids":["synthetic"],"category_keys":["unclassified"],"precisions":["source_reported"]});
        let streamed = encode_map_feed(CompactMapFeed { dictionaries: dictionaries.clone(), features: MapFeedSequence(rows.iter()), format: "compact-v1" }, &meta).unwrap();
        let expected = json!({"api_version":"v2","data":{"format":"compact-v1","dictionaries":dictionaries,"features":rows},"meta":meta});
        assert_eq!(streamed, expected.to_string().into_bytes());
    }

    #[test]
    fn map_feed_serialization_does_not_materialize_the_feature_iterator() {
        use std::{cell::Cell, rc::Rc};
        struct Feature { live: Rc<Cell<usize>> }
        impl Serialize for Feature {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> { serializer.serialize_u8(1) }
        }
        impl Drop for Feature { fn drop(&mut self) { self.live.set(self.live.get() - 1); } }
        let (live, peak) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
        let features = (0..1000).map(|_| {
            live.set(live.get() + 1); peak.set(peak.get().max(live.get()));
            Feature { live: live.clone() }
        });
        let encoded = encode_map_feed(GeoJsonMapFeed { features: MapFeedSequence(features), kind: "FeatureCollection" }, &json!({})).unwrap();
        assert_eq!(peak.get(), 1);
        assert_eq!(live.get(), 0);
        assert_eq!(serde_json::from_slice::<Value>(&encoded).unwrap()["data"]["features"].as_array().unwrap().len(), 1000);
    }

    #[test]
    fn map_feed_cache_is_byte_bounded_and_oversized_responses_remain_servable() {
        let mut cache = PublicMapFeedCache::default();
        for key in ["a", "b", "c"] { cache.put(key.into(), vec![0; 10].into(), "application/json", 24); }
        assert!(!cache.entries.contains_key("a"));
        assert_eq!(cache.entries.values().map(|entry| entry.body.len()).sum::<usize>(), 20);
        cache.put("b".into(), vec![0; 3].into(), "application/json", 24);
        assert_eq!(cache.entries.values().map(|entry| entry.body.len()).sum::<usize>(), 13);
        let large = cache.put("large".into(), vec![0; 25].into(), "application/json", 24);
        assert_eq!(large.body.len(), 25);
        assert!(!cache.entries.contains_key("large"));
        for index in 0..20 { cache.put(index.to_string(), vec![0; 1].into(), "application/json", 100); }
        assert_eq!(cache.entries.len(), PUBLIC_MAP_FEED_CACHE_MAX_ENTRIES);
    }

    #[tokio::test]
    async fn map_feed_responses_share_cached_bytes_and_preserve_validators() {
        let entry = PublicMapFeedCacheEntry { body: axum::body::Bytes::from_static(b"synthetic-feed"), content_type: "application/json", last_used: 0 };
        let pointer = entry.body.as_ptr();
        let response = public_map_feed_response(&HeaderMap::new(), entry.clone(), "r1", "official", "abc", 7);
        assert_eq!(response.headers()[axum::http::header::ETAG], "\"abc-7\"");
        assert_eq!(response.headers()["x-uec-release-id"], "r1");
        let body = axum::body::to_bytes(response.into_body(), 100).await.unwrap();
        assert_eq!(body.as_ptr(), pointer);
        let mut headers = HeaderMap::new(); headers.insert(axum::http::header::IF_NONE_MATCH, HeaderValue::from_static("\"abc-7\""));
        let response = public_map_feed_response(&headers, entry.clone(), "r1", "official", "abc", 7);
        assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
        assert!(axum::body::to_bytes(response.into_body(), 100).await.unwrap().is_empty());
        assert_eq!(public_map_feed_response(&headers, entry, "r1", "official", "abc", 8).status(), StatusCode::OK);
    }

    #[test]
    #[ignore = "explicit synthetic memory measurement; never uses a database"]
    fn map_feed_memory_probe() {
        let count = 120_000;
        let feature = |index| json!({"type":"Feature","id":uuid::Uuid::from_u128(index),
            "geometry":{"type":"Point","coordinates":[0.0,1.0]},
            "properties":{"facility_id":uuid::Uuid::from_u128(index),"source_id":"synthetic.source",
            "country_code":"ZZ","category_key":"animal_keeping_and_production",
            "category_keys":["animal_keeping_and_production","other_regulated_premises"],"precision":"source_reported","weight":1}});
        let meta = json!({"feature_count":count,"public_record_count":count,"unmapped_count":0});
        let legacy = matches!(std::env::var("UEC_MAP_FEED_MEMORY_PROBE").as_deref(), Ok("legacy"));
        let body = if legacy {
            let data = { let features = (0..count).map(feature).collect::<Vec<_>>(); json!({"type":"FeatureCollection","features":features}) };
            Json(json!({"api_version":"v2","data":data,"meta":meta})).to_string().into_bytes()
        } else { encode_map_feed(GeoJsonMapFeed { features: MapFeedSequence((0..count).map(feature)), kind: "FeatureCollection" }, &meta).unwrap() };
        assert!(!body.is_empty());
        println!("synthetic features={count} encoded_bytes={} legacy={legacy}", body.len());
    }

    #[test]
    fn facet_cache_only_accepts_unfiltered_requests() {
        let defaults: V2LocationParams = serde_json::from_value(json!({
            "release_id":"synthetic-release", "profile":"official"
        })).unwrap();
        assert!(defaults.facets_are_unfiltered());
        for field in ["country_code", "source_id", "region", "category", "category_keys", "source_type",
                      "display_precision", "lifecycle_status", "q", "min_lon", "min_lat", "max_lon",
                      "max_lat", "radius_km", "latitude", "longitude"] {
            let mut query = json!({"release_id":"synthetic-release", "profile":"official"});
            query[field] = json!("synthetic-filter");
            let filtered: V2LocationParams = serde_json::from_value(query).unwrap();
            assert!(!filtered.facets_are_unfiltered(), "filtered dimension {field} cannot reuse global counts");
            assert_eq!(filtered.filters_except_taxonomy_are_unfiltered(), field == "category_keys");
        }
    }

    #[test]
    fn global_category_totals_count_overlapping_facilities_once() {
        let slaughter = 1 << V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == "slaughter").unwrap();
        let processing = 1 << V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == "processing_and_preparation").unwrap();
        let snapshot = PublicFacetsSnapshot {
            body: Arc::from(r#"{"dimensions":{"display_precision":[{"count":7}]}}"#),
            category_counts: [(0,1),(slaughter,2),(processing,3),(slaughter|processing,1)].into(),
            country_counts: Default::default(),
        };
        assert_eq!(public_facility_total(&snapshot, None), Some(7));
        assert_eq!(public_facility_total(&snapshot, Some(&["slaughter".into()])), Some(3));
        assert_eq!(public_facility_total(&snapshot, Some(&["processing_and_preparation".into()])), Some(4));
        assert_eq!(public_facility_total(&snapshot, Some(&["slaughter".into(), "processing_and_preparation".into(), "slaughter".into()])), Some(6));
        assert_eq!(public_facility_total(&snapshot, Some(&["unclassified".into()])), Some(0));
        assert_eq!(public_facility_total(&snapshot, Some(&["unsupported".into()])), None);
    }

    #[test]
    fn country_category_totals_match_observations_without_double_counting_facilities() {
        let slaughter = 1 << V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == "slaughter").unwrap();
        let processing = 1 << V2_TAXONOMY_PRIMARY_CATEGORIES.iter().position(|key| *key == "processing_and_preparation").unwrap();
        let snapshot = PublicFacetsSnapshot {
            body: Arc::from("{}"), category_counts: Default::default(),
            country_counts: [
                (vec![("BR".into(), slaughter), ("US".into(), processing)], 3),
                (vec![("US".into(), slaughter)], 2),
                (vec![("BR".into(), 0)], 1),
            ].into(),
        };
        assert_eq!(public_country_facility_total(&snapshot, "BR", None), Some(4));
        assert_eq!(public_country_facility_total(&snapshot, "US", None), Some(5));
        assert_eq!(public_country_facility_total(&snapshot, "BR,US,BR", None), Some(6));
        assert_eq!(public_country_facility_total(&snapshot, "BR", Some(&["processing_and_preparation".into()])), Some(0));
        assert_eq!(public_country_facility_total(&snapshot, "US", Some(&["processing_and_preparation".into()])), Some(3));
        assert_eq!(public_country_facility_total(&snapshot, "BR,US", Some(&["slaughter".into()])), Some(5));
        assert_eq!(public_country_facility_total(&snapshot, "JP", None), Some(0));
        assert_eq!(public_country_facility_total(&snapshot, "BR", Some(&["unsupported".into()])), None);
    }

    #[test]
    fn facet_cache_is_bounded_and_keeps_recent_entries() {
        let mut cache = PublicFacetsCache::default();
        for index in 0..PUBLIC_FACETS_CACHE_MAX_ENTRIES {
            cache.put(index.to_string(), Arc::from("synthetic body"), Default::default(), Default::default());
        }
        assert!(cache.get("0").is_some());
        cache.put("next".into(), Arc::from("next body"), Default::default(), Default::default());
        assert_eq!(cache.entries.len(), PUBLIC_FACETS_CACHE_MAX_ENTRIES);
        assert!(cache.get("0").is_some());
        assert!(cache.get("1").is_none());
    }

    #[test]
    fn private_reference_lookup_accepts_provider_feed_keys_and_preserves_boundaries() {
        let key_sql = real_preview_reference_key_sql();
        let lookup_sql = real_preview_reference_lookup_sql();
        assert!(key_sql.contains("THEN 'provider_address_point_private'"));
        assert!(key_sql.contains("THEN 'provider_locality_approximate'"));
        assert!(key_sql.contains("ELSE 'city_reference'"));
        assert!(lookup_sql.contains("candidate.default_map_scope=true"));
        assert!(lookup_sql.contains("candidate.location_class <> 'numeric_source_coordinate'"));
        assert!(lookup_sql.contains("candidate.source_id,candidate.snapshot_sha256) IN (SELECT source_id,snapshot_sha256 FROM latest)"));
        assert!(lookup_sql.contains("candidate.source_id=$4"));
        assert!(lookup_sql.contains("candidate.candidate_id>$2"));
        assert!(lookup_sql.contains("AND (md5((CASE"));
        assert!(lookup_sql.contains("OR md5('city-reference:' ||"));
    }

    #[test]
    fn manifest_validator_etag_changes_when_suppression_generation_changes() {
        assert_ne!(release_manifest_etag("abc", 7), release_manifest_etag("abc", 8));
        assert_eq!(release_manifest_etag("abc", 7), "\"abc-7\"");
    }

    #[test]
    fn public_release_id_is_bounded_and_path_safe() {
        assert!(valid_public_release_id("v0-candidate-2026-10-04-r3"));
        assert!(!valid_public_release_id(""));
        assert!(!valid_public_release_id("../private"));
        assert!(!valid_public_release_id("release/secret"));
        assert!(!valid_public_release_id(&"r".repeat(161)));
    }

    #[tokio::test]
    async fn public_map_feed_requires_a_valid_pinned_release_before_database_access() {
        let state = || ApiState {
            database: None,
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        for (params, expected) in [
            (PublicMapFeedParams { profile: Some("private".into()), release_id: Some("r1".into()), format: None }, StatusCode::BAD_REQUEST),
            (PublicMapFeedParams { profile: None, release_id: None, format: None }, StatusCode::BAD_REQUEST),
            (PublicMapFeedParams { profile: None, release_id: Some("../private".into()), format: None }, StatusCode::BAD_REQUEST),
            (PublicMapFeedParams { profile: None, release_id: Some("r1".into()), format: None }, StatusCode::SERVICE_UNAVAILABLE),
        ] {
            let response = get_v2_public_map_feed_handler(
                axum::extract::State(state()),
                HeaderMap::new(),
                Query(params),
            ).await;
            assert_eq!(response.status(), expected);
        }
    }

    #[test]
    fn conditional_etag_matches_lists_and_weak_get_validators() {
        let mut headers = HeaderMap::new();
        headers.insert(axum::http::header::IF_NONE_MATCH, "\"old\", W/\"abc-7\"".parse().unwrap());
        assert!(if_none_match(&headers, "\"abc-7\""));
        headers.insert(axum::http::header::IF_NONE_MATCH, "\"old\"".parse().unwrap());
        assert!(!if_none_match(&headers, "\"abc-7\""));
    }

    #[tokio::test]
    async fn public_map_matches_validate_release_filters_and_reject_pagination() {
        for (params, expected) in [
            (json!({}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"../private"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","limit":"100"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","cursor":"00000000-0000-0000-0000-000000000001"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","profile":"private"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","category_keys":"invented"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","min_lon":"0"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","radius_km":"25","latitude":"0","longitude":"0"}), StatusCode::SERVICE_UNAVAILABLE),
            (json!({"release_id":"r1","q":"poultry","country_code":"ES"}), StatusCode::SERVICE_UNAVAILABLE),
            (json!({"release_id":"r1","q":"e"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","q":"a.+b"}), StatusCode::BAD_REQUEST),
            (json!({"release_id":"r1","q":"屠宰"}), StatusCode::SERVICE_UNAVAILABLE),
            (json!({"release_id":"r1","us_state":"US-OH"}), StatusCode::SERVICE_UNAVAILABLE),
            (json!({"release_id":"r1","us_state":"US-ZZ"}), StatusCode::BAD_REQUEST),
        ] {
            let state = ApiState { database: None, community_database: None,
                dev_preview_token: None, dev_test_release_id: None, dev_test_release_token: None };
            let response = get_v2_map_matches_handler(State(state), Query(serde_json::from_value(params).unwrap())).await.into_response();
            assert_eq!(response.status(), expected);
        }
    }

    #[tokio::test]
    async fn public_map_tile_rejects_out_of_range_coordinates_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let response = get_v2_map_tile_handler(
            axum::extract::State(state),
            Path(PublicMapTilePath {
                release_id: "release-a".into(),
                tile_path: "15/0/0.mvt".into(),
            }),
            HeaderMap::new(),
            Query(PublicMapTileParams { profile: None }),
        )
        .await
        .into_response();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[test]
    fn real_preview_source_links_are_https_only_and_uncredentialed() {
        assert_eq!(
            real_preview_https_url(Some("https://example.test/source".into())),
            Some("https://example.test/source".into())
        );
        assert!(real_preview_https_url(Some("http://example.test/source".into())).is_none());
        assert!(real_preview_https_url(Some("https://user@example.test/source".into())).is_none());
        assert!(real_preview_https_url(Some("not a URL".into())).is_none());
    }

    #[test]
    fn fsis_source_coordinates_keep_a_private_unverified_precision_category() {
        assert_eq!(
            real_preview_coordinate_precision("us.fsis", Some("source-provided")),
            "source_provided_unverified"
        );
        assert_ne!(
            real_preview_coordinate_precision("us.fsis", Some("source-provided")),
            "source_numeric_pending_review"
        );
        assert_eq!(
            real_preview_coordinate_precision("other.source", Some("source-provided")),
            "approximate_source_precision_unknown_pending_review"
        );
        let source = include_str!("lib.rs");
        assert!(source.matches("CASE WHEN source_id = 'us.fsis' AND coordinate_precision = 'source-provided' THEN 'source_provided_unverified'").count() >= 2);
    }

    #[test]
    fn source_coordinates_with_display_provenance_remain_source_points_not_locality_references() {
        assert_eq!(real_preview_map_geometry_kind("numeric_source_coordinate"), "source_coordinate");
        assert_eq!(real_preview_map_geometry_kind("city_postal"), "city_reference");
        assert_eq!(
            real_preview_coordinate_precision("ca.ontario.meat-plants", Some("source-provided-unspecified")),
            "approximate_source_precision_unknown_pending_review"
        );
        let source = include_str!("lib.rs");
        assert!(source.contains("FROM current_map WHERE display_geometry_source IS NULL OR location_class='numeric_source_coordinate'"));
        assert!(source.contains("FROM current_map WHERE display_geometry_source IS NOT NULL AND location_class<>'numeric_source_coordinate'"));
    }

    #[test]
    fn local_capital_core_reference_is_disclosed_as_coarse_not_facility_or_centroid() {
        assert_eq!(
            real_preview_reference_disclosure(Some(
                "Idescat capital-core point; approximate locality reference; not facility coordinates",
            )),
            (
                "locality_reference_coarse",
                "locality_reference_coarse",
                "locality_reference_not_facility_or_centroid",
            )
        );
        assert_eq!(
            real_preview_reference_disclosure(Some("Etalab commune centre")),
            (
                "city_reference_approximate",
                "administrative-reference-centre-approximate",
                "approximate_city_location_not_facility_point",
            )
        );
    }

    #[test]
    fn geoapify_private_display_exposes_precision_and_heuristic_status() {
        assert_eq!(
            real_preview_provider_display_disclosure(Some(
                "Geoapify; high rank confidence heuristic and normalized source-address line match; private preview only",
            )),
            Some((
                "provider_address_point_high_confidence",
                "Private preview Geoapify address match — high-confidence heuristic; not project-approved or published",
                "automated_high_confidence_private_display",
            ))
        );
        assert_eq!(
            real_preview_provider_display_disclosure(Some(
                "Geoapify; rank confidence >= 0.90 heuristic and normalized source-address line match; private preview only",
            )),
            Some((
                "provider_address_point_high_confidence",
                "Private preview Geoapify address match — high-confidence heuristic; not project-approved or published",
                "automated_high_confidence_private_display",
            ))
        );
        assert_eq!(
            real_preview_provider_display_disclosure(Some(
                "Geoapify; high rank confidence locality and Australia match; approximate city point, not facility coordinates; private preview only",
            )),
            Some((
                "provider_locality_approximate",
                "Approximate Geoapify city location — not a facility point; private preview only",
                "approximate_provider_locality_private_display",
            ))
        );
        assert_eq!(real_preview_provider_display_disclosure(Some("Local reference")), None);
    }

    #[test]
    fn real_preview_map_feed_classifies_current_and_legacy_geoapify_address_evidence() {
        let source = include_str!("lib.rs");
        let current = "display_geometry_source LIKE 'Geoapify; rank confidence >= 0.90 heuristic and normalized source-address%'";
        let legacy = "display_geometry_source LIKE 'Geoapify; high rank confidence heuristic and normalized source-address%'";
        assert!(source.matches(current).count() >= 2);
        assert!(source.matches(legacy).count() >= 2);
    }

    #[test]
    fn real_preview_never_exposes_zero_or_invalid_coordinates_as_points() {
        assert_eq!(
            safe_real_preview_location(
                "numeric_source_coordinate",
                true,
                false,
                Some(0.0),
                Some(0.0)
            ),
            ("city_postal".into(), None, None)
        );
        assert_eq!(
            safe_real_preview_location(
                "numeric_source_coordinate",
                false,
                false,
                Some(0.0),
                Some(0.0)
            ),
            ("unmapped_private_observation".into(), None, None)
        );
        assert_eq!(
            safe_real_preview_location(
                "numeric_source_coordinate",
                false,
                true,
                Some(91.0),
                Some(181.0)
            ),
            ("city_postal".into(), None, None)
        );
        assert_eq!(
            safe_real_preview_location(
                "numeric_source_coordinate",
                false,
                false,
                Some(91.0),
                Some(181.0)
            ),
            ("unmapped_private_observation".into(), None, None)
        );
        assert_eq!(
            safe_real_preview_location(
                "numeric_source_coordinate",
                false,
                false,
                Some(45.0),
                Some(12.0)
            ),
            ("numeric_source_coordinate".into(), Some(45.0), Some(12.0))
        );
        assert_eq!(
            safe_real_preview_location("city_postal", true, false, Some(0.0), Some(0.0)),
            ("city_postal".into(), None, None)
        );
        assert_eq!(
            safe_real_preview_location("city_postal", false, false, None, None),
            ("unmapped_private_observation".into(), None, None)
        );
    }

    async fn test_state() -> ApiState {
        let mut config = deadpool_postgres::Config::new();
        config.url = Some(std::env::var("UEC_DATABASE_URL").unwrap_or_else(|_| {
            "postgresql://uec:uec-local-development-only@localhost:5433/uec".into()
        }));
        ApiState {
            database: Some(
                config
                    .create_pool(Some(deadpool_postgres::Runtime::Tokio1), NoTls)
                    .unwrap(),
            ),
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        }
    }

    #[test]
    fn versioned_contract_lists_supported_profiles_and_error_shape() {
        let contract: serde_json::Value =
            serde_json::from_str(include_str!("../docs/api/v2-contract.json")).unwrap();
        assert_eq!(contract["version"], "v2");
        assert_eq!(contract["profiles"].as_array().unwrap().len(), 3);
        assert_eq!(contract["error"]["shape"]["api_version"], "v2");
        assert_eq!(
            contract["endpoints"]["GET /api/v2/discovery/facets"]["success"]["meta"]["coverage_scope"],
            "selected_promoted_release_public_facilities"
        );
        assert!(contract["endpoints"]["GET /api/v2/discovery/facets"]["success"]["meta"]["count_semantics"]
            .as_str().unwrap().contains("not story-wide"));
    }

    #[test]
    fn test_csv_escapes_formula_prefixes_without_mutating_evidence() {
        for value in ["=SUM(A1)", "+cmd", "-cmd", "@cmd"] {
            assert_eq!(csv_safe_value(value.to_string()), format!("'{}", value));
        }
        assert_eq!(csv_safe_value("Facility".into()), "Facility");
    }

    #[test]
    fn candidate_preview_rejects_non_loopback_host_and_origin() {
        let mut local = HeaderMap::new();
        local.insert("host", "127.0.0.1:8000".parse().unwrap());
        assert!(preview_request_is_local(&local));
        local.insert("origin", "https://localhost:3000".parse().unwrap());
        assert!(preview_request_is_local(&local));
        local.insert("origin", "https://attacker.example".parse().unwrap());
        assert!(!preview_request_is_local(&local));
        local.insert("host", "preview.example:8000".parse().unwrap());
        local.remove("origin");
        assert!(!preview_request_is_local(&local));
    }

    #[tokio::test]
    async fn real_preview_requires_local_ephemeral_credential_and_disables_cache() {
        let route = Router::new()
            .route(
                "/dev/real-preview/counts",
                axum::routing::get(get_real_preview_counts_handler),
            )
            .with_state(ApiState {
                database: None,
                community_database: None,
                dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
                dev_test_release_id: None,
                dev_test_release_token: None,
            });
        let response = route
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/counts")
                    .header("host", "127.0.0.1:8000")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(response.headers().get("cache-control").unwrap(), "no-store");

        let response = route
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/counts")
                    .header("host", "127.0.0.1:8000")
                    .header("x-uec-dev-preview-token", "wrong")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let response = route
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/counts")
                    .header("host", "preview.example:8000")
                    .header(
                        "x-uec-dev-preview-token",
                        "local-test-token-with-at-least-32-characters",
                    )
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn real_preview_rejects_unbounded_inputs_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let response = Router::new()
            .route("/dev/real-preview/viewport", axum::routing::get(get_real_preview_viewport_handler))
            .with_state(state)
            .oneshot(Request::builder().uri("/dev/real-preview/viewport?west=-180&south=-90&east=180&north=90&limit=501")
                .header("host", "127.0.0.1:8000").header("x-uec-dev-preview-token", "local-test-token-with-at-least-32-characters")
                .body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert_eq!(response.headers().get("cache-control").unwrap(), "no-store");
    }

    #[test]
    fn real_preview_taxonomy_category_filter_is_allowlisted_or_semantics() {
        assert_eq!(
            parse_real_preview_taxonomy_categories(Some("slaughter,processing_and_preparation,slaughter")).unwrap(),
            Some(vec!["slaughter".to_string(), "processing_and_preparation".to_string()]),
        );
        assert_eq!(parse_real_preview_taxonomy_categories(None).unwrap(), None);
        assert!(parse_real_preview_taxonomy_categories(Some("slaughter house")).is_err());
        assert!(parse_real_preview_taxonomy_categories(Some(&"x".repeat(513))).is_err());
        assert!(REAL_PREVIEW_TAXONOMY_SELECT_SQL.contains("candidate_taxonomy_assignment_sets"));
        assert!(REAL_PREVIEW_TAXONOMY_SELECT_SQL.contains("candidate_taxonomy_assignments"));
        assert!(REAL_PREVIEW_TAXONOMY_SELECT_SQL.contains("ORDER BY s.created_at DESC,s.assignment_set_id DESC"));
    }

    #[tokio::test]
    async fn real_preview_rejects_invalid_taxonomy_filter_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let response = Router::new()
            .route("/dev/real-preview/locations", axum::routing::get(get_real_preview_list_handler))
            .with_state(state)
            .oneshot(Request::builder()
                .uri("/dev/real-preview/locations?category_keys=slaughter%20house")
                .header("host", "127.0.0.1:8000")
                .header("x-uec-dev-preview-token", "local-test-token-with-at-least-32-characters")
                .body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn real_preview_map_tiles_reject_invalid_coordinates_and_source_filters() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let router = Router::new()
            .route(
                "/dev/real-preview/map/tiles/{z}/{x}/{y}",
                axum::routing::get(get_real_preview_map_tile_handler),
            )
            .with_state(state);
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/map/tiles/2/4/0")
                    .header("host", "127.0.0.1:8000")
                    .header(
                        "x-uec-dev-preview-token",
                        "local-test-token-with-at-least-32-characters",
                    )
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert_eq!(response.headers().get("cache-control").unwrap(), "no-store");

        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/map/tiles/2/1/1?source_id=bad%2Fsource")
                    .header("host", "127.0.0.1:8000")
                    .header(
                        "x-uec-dev-preview-token",
                        "local-test-token-with-at-least-32-characters",
                    )
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let response = router
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/map/tiles/2/1/1?cluster_cutoff=7.25")
                    .header("host", "127.0.0.1:8000")
                    .header(
                        "x-uec-dev-preview-token",
                        "local-test-token-with-at-least-32-characters",
                    )
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn real_preview_map_feed_preserves_auth_no_store_and_source_validation() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let router = Router::new()
            .route("/dev/real-preview/map/feed", axum::routing::get(get_real_preview_map_feed_handler))
            .with_state(state);
        let request = |uri: &str, token: Option<&str>| {
            let mut builder = Request::builder().uri(uri).header("host", "127.0.0.1:8000");
            if let Some(token) = token {
                builder = builder.header(DEV_PREVIEW_TOKEN_HEADER, token);
            }
            builder.body(Body::empty()).unwrap()
        };
        let missing_auth = router.clone().oneshot(request("/dev/real-preview/map/feed", None)).await.unwrap();
        assert_eq!(missing_auth.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(missing_auth.headers().get("cache-control").unwrap(), "no-store");

        let invalid_source = router.oneshot(request(
            "/dev/real-preview/map/feed?source_id=bad%2Fsource",
            Some("local-test-token-with-at-least-32-characters"),
        )).await.unwrap();
        assert_eq!(invalid_source.status(), StatusCode::BAD_REQUEST);
        assert_eq!(invalid_source.headers().get("cache-control").unwrap(), "no-store");

        let underscore_source = Router::new()
            .route("/dev/real-preview/map/feed", axum::routing::get(get_real_preview_map_feed_handler))
            .with_state(ApiState {
                database: None,
                community_database: None,
                dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
                dev_test_release_id: None,
                dev_test_release_token: None,
            })
            .oneshot(request(
                "/dev/real-preview/map/feed?source_id=fss_approved_establishments",
                Some("local-test-token-with-at-least-32-characters"),
            ))
            .await
            .unwrap();
        assert_eq!(underscore_source.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[test]
    fn compact_map_units_conserve_weight_at_every_cluster_zoom() {
        // A numeric point contributes one; a coarse reference contributes its
        // grouped member count. Any z0–14 cluster partition must preserve sum.
        let units = [("us.fsis", 1_i64), ("us.fsis", 7), ("it.853-2004", 3)];
        let expected: i64 = units.iter().map(|(_, weight)| weight).sum();
        for zoom in 0..=14 {
            let mut clusters = std::collections::BTreeMap::<(&str, i64), i64>::new();
            for (source, weight) in units {
                // The cell id models any deterministic partition at this zoom;
                // source remains part of the key to prevent cross-source merges.
                let cell = (zoom as i64 + weight) % (i64::from(zoom) + 1);
                *clusters.entry((source, cell)).or_default() += weight;
            }
            assert_eq!(clusters.values().sum::<i64>(), expected);
            assert_eq!(
                clusters
                    .iter()
                    .filter(|((source, _), _)| *source == "us.fsis")
                    .map(|(_, weight)| *weight)
                    .sum::<i64>(),
                8
            );
            assert_eq!(
                clusters
                    .iter()
                    .filter(|((source, _), _)| *source == "it.853-2004")
                    .map(|(_, weight)| *weight)
                    .sum::<i64>(),
                3
            );
        }
    }

    #[test]
    fn real_preview_mvt_tile_cache_separates_snapshot_filter_and_coordinates() {
        let cache = RealPreviewMvtTileCache::default();
        let key = RealPreviewMvtTileCacheKey {
            contract_version: REAL_PREVIEW_MVT_CONTRACT_VERSION,
            snapshot_boundary: "snapshot-a".into(),
            source_id: None,
            cluster_cutoff_half_steps: 15,
            z: 4,
            x: 3,
            y: 5,
        };
        cache.insert(key.clone(), vec![1, 2, 3]);
        assert_eq!(cache.get(&key).as_deref(), Some(&[1, 2, 3][..]));

        let changed_snapshot = RealPreviewMvtTileCacheKey {
            snapshot_boundary: "snapshot-b".into(),
            ..key.clone()
        };
        let source_filtered = RealPreviewMvtTileCacheKey {
            source_id: Some("us.fsis".into()),
            ..key.clone()
        };
        let changed_cutoff = RealPreviewMvtTileCacheKey {
            cluster_cutoff_half_steps: 16,
            ..key.clone()
        };
        let adjacent_tile = RealPreviewMvtTileCacheKey { x: 4, ..key };
        assert!(cache.get(&changed_snapshot).is_none());
        assert!(cache.get(&source_filtered).is_none());
        assert!(cache.get(&changed_cutoff).is_none());
        assert!(cache.get(&adjacent_tile).is_none());
    }

    #[test]
    fn real_preview_cluster_cutoff_accepts_only_half_zoom_steps() {
        assert!(valid_real_preview_cluster_cutoff(4.0));
        assert!(valid_real_preview_cluster_cutoff(7.5));
        assert!(valid_real_preview_cluster_cutoff(14.0));
        assert!(!valid_real_preview_cluster_cutoff(3.5));
        assert!(!valid_real_preview_cluster_cutoff(14.5));
        assert!(!valid_real_preview_cluster_cutoff(7.25));
        assert!(!valid_real_preview_cluster_cutoff(f64::NAN));
    }

    #[test]
    fn real_preview_density_clusters_cross_old_cell_boundaries_and_are_stable() {
        let members = vec![
            RealPreviewClusterMember { feature_key: "a".into(), kind: "source_coordinate".into(), source_id: Some("us.fsis".into()), precision: "source-provided".into(), weight: 1, x: 999.0, y: 1000.0 },
            RealPreviewClusterMember { feature_key: "b".into(), kind: "source_coordinate".into(), source_id: Some("us.fsis".into()), precision: "source-provided".into(), weight: 1, x: 1001.0, y: 1000.0 },
            RealPreviewClusterMember { feature_key: "c".into(), kind: "source_coordinate".into(), source_id: Some("us.fsis".into()), precision: "source-provided".into(), weight: 1, x: 1004.0, y: 1001.0 },
            RealPreviewClusterMember { feature_key: "city".into(), kind: "city_reference".into(), source_id: None, precision: "locality_reference_coarse".into(), weight: 4, x: 1003.0, y: 1002.0 },
            RealPreviewClusterMember { feature_key: "sparse".into(), kind: "source_coordinate".into(), source_id: Some("us.fsis".into()), precision: "source-provided".into(), weight: 1, x: 2000.0, y: 2000.0 },
        ];
        let first = real_preview_build_cluster_features(members.clone(), 10.0, 2);
        let second = real_preview_build_cluster_features(members.into_iter().rev().collect(), 10.0, 2);
        let first_cluster = first.iter().find(|feature| feature.kind == "cluster").unwrap();
        let second_cluster = second.iter().find(|feature| feature.kind == "cluster").unwrap();
        assert_eq!(first_cluster.feature_key, second_cluster.feature_key);
        assert_eq!(first_cluster.count, 7, "city references contribute their represented weight");
        assert!((first_cluster.x - 1001.75).abs() < 0.001);
        assert!(first.iter().any(|feature| feature.feature_key == "sparse" && feature.kind == "source_coordinate"));
        assert_eq!(first.len(), 2);
    }

    #[test]
    fn real_preview_hierarchy_tile_selection_is_bounded_and_wraps_the_antimeridian() {
        let half_world = std::f64::consts::PI * 6_378_137.0;
        let features = vec![
            RealPreviewHierarchyFeature { feature_key: "near-west-edge".into(), parent_key: None,
                kind: "cluster".into(), count: 3, precision: "mixed_location_cluster".into(),
                next_zoom: 3, x: half_world - 1000.0, y: 0.0 },
            RealPreviewHierarchyFeature { feature_key: "far-away".into(), parent_key: None,
                kind: "cluster".into(), count: 3, precision: "mixed_location_cluster".into(),
                next_zoom: 3, x: 0.0, y: 0.0 },
        ];
        let selected = real_preview_hierarchy_tile_features(&features, 2, 0, 2);
        assert_eq!(selected.len(), 1);
        assert_eq!(selected[0].feature_key, "near-west-edge");
        assert!(selected[0].x < -half_world, "wrapped copy must clip into the westmost tile");
    }

    #[tokio::test]
    async fn real_preview_reference_rejects_non_opaque_keys_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: Some("local-test-token-with-at-least-32-characters".into()),
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let router = Router::new()
            .route(
                "/dev/real-preview/map/references/{reference_key}",
                axum::routing::get(get_real_preview_reference_handler),
            )
            .with_state(state);
        let response = router
            .oneshot(
                Request::builder()
                    .uri("/dev/real-preview/map/references/not-an-opaque-key")
                    .header("host", "127.0.0.1:8000")
                    .header(
                        "x-uec-dev-preview-token",
                        "local-test-token-with-at-least-32-characters",
                    )
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert_eq!(response.headers().get("cache-control").unwrap(), "no-store");
    }

    #[tokio::test]
    async fn filter_metadata_is_versioned_and_allowlisted() {
        let response = get_v2_filter_metadata_handler().await.into_response();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(V2_CATEGORIES.len(), 4);
        assert!(!V2_COUNTRIES.contains(&"ZZ"));
    }

    #[tokio::test]
    async fn discovery_rejects_incomplete_or_conflicting_spatial_queries() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        for uri in [
            "/api/v2/locations?min_lon=8&min_lat=54&max_lon=13",
            "/api/v2/locations?latitude=56&longitude=10",
            "/api/v2/locations?min_lon=8&min_lat=54&max_lon=13&max_lat=58&latitude=56&longitude=10&radius_km=10",
        ] {
            let response = Router::new()
                .route(
                    "/api/v2/locations",
                    axum::routing::get(get_v2_locations_handler),
                )
                .with_state(state.clone())
                .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{uri}");
        }
    }

    #[tokio::test]
    async fn list_rejects_an_unsupported_profile_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let response = Router::new()
            .route(
                "/api/v2/locations",
                axum::routing::get(get_v2_locations_handler),
            )
            .with_state(state)
            .oneshot(
                Request::builder()
                    .uri("/api/v2/locations?profile=untrusted")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["api_version"], "v2");
        assert_eq!(json["error"]["code"], "invalid_profile");
    }

    #[test]
    fn map_artifact_accepts_legacy_and_compact_taxonomy_feature_schemas() {
        let v1 = json!({"feature_schema_version":"uec-map-feature-v1","feature_properties":["feature_key","kind","count","exact_count","coarse_count","next_zoom","record_id","category_key"]});
        let v2 = json!({"feature_schema_version":"uec-map-feature-v2","feature_properties":["feature_key","kind","count","exact_count","coarse_count","next_zoom","record_id","category_key","category_keys_compact"]});
        assert!(map_artifact_feature_schema_valid(&v1));
        assert!(map_artifact_feature_schema_valid(&v2));
        let invalid = json!({"feature_schema_version":"uec-map-feature-v2","feature_properties":["feature_key","category_keys_compact"]});
        assert!(!map_artifact_feature_schema_valid(&invalid));
    }

    #[tokio::test]
    async fn taxonomy_category_filters_validate_keys_before_database_access() {
        let state = ApiState {
            database: None,
            community_database: None,
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        };
        let app = || Router::new()
            .route("/api/v2/locations", axum::routing::get(get_v2_locations_handler))
            .with_state(state.clone());
        let invalid = app().oneshot(Request::builder().uri("/api/v2/locations?category_keys=slaughter%20house").body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
        let body = axum::body::to_bytes(invalid.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["error"]["code"], "invalid_category_keys");
        assert_eq!(V2_TAXONOMY_PRIMARY_CATEGORIES.len(), 6);
    }

    #[tokio::test]
    async fn public_country_and_source_filters_validate_before_database_access() {
        let state = ApiState { database: None, community_database: None, dev_preview_token: None, dev_test_release_id: None, dev_test_release_token: None };
        let app = Router::new().route("/api/v2/locations", axum::routing::get(get_v2_locations_handler)).with_state(state);
        for query in ["country_code=US,NL&source_id=us.fsis,nl.test", "display_precision=city,approximate"] {
            let response = app.clone().oneshot(Request::builder().uri(format!("/api/v2/locations?{query}")).body(Body::empty()).unwrap()).await.unwrap();
            assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        }
        for query in ["source_id=us.fsis%27", "source_id=", "country_code=US,invalid"] {
            let response = app.clone().oneshot(Request::builder().uri(format!("/api/v2/locations?{query}")).body(Body::empty()).unwrap()).await.unwrap();
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        }
    }

    #[tokio::test]
    async fn v2_response_is_json_when_database_is_configured() {
        if std::env::var_os("UEC_DATABASE_URL").is_none() {
            return;
        }
        let response = Router::new()
            .route(
                "/api/v2/locations",
                axum::routing::get(get_v2_locations_handler),
            )
            .with_state(test_state().await)
            .oneshot(
                Request::builder()
                    .uri("/api/v2/locations?country_code=DK")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = response.status();
        if status != StatusCode::OK {
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            panic!(
                "unexpected status {status}: {}",
                String::from_utf8_lossy(&body)
            );
        }
        assert_eq!(
            response.headers().get("content-type").unwrap(),
            "application/json"
        );
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["api_version"], "v2");
        assert!(json["data"].is_array());
        assert!(json["meta"]["coverage_note"].is_string());
    }

    #[tokio::test]
    async fn v2_filters_are_accepted_without_bypassing_public_release_gate() {
        if std::env::var_os("UEC_DATABASE_URL").is_none() {
            return;
        }
        for uri in [
            "/api/v2/locations?country_code=DK&category=retail_and_prepared_food",
            "/api/v2/locations?display_precision=city&lifecycle_status=active_observed",
        ] {
            let response = Router::new()
                .route(
                    "/api/v2/locations",
                    axum::routing::get(get_v2_locations_handler),
                )
                .with_state(test_state().await)
                .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(json["api_version"], "v2");
            assert!(json["data"].as_array().unwrap().is_empty());
        }
    }

    #[test]
    fn test_release_detail_allowlists_safe_normalized_fields_only() {
        let detail = test_release_allowlisted_detail("us.fsis",
            r#"{"alternate_names":["Approved DBA"],"species_slaughtered":{"cattle":true,"poultry":"no"},"processing_activities":{"cutting":false},"source_volume_categories":[{"code":"2.0","provenance":"processing_volume_category"}],"establishment_id":"E-1","grant_date":"2026-01-01","activity_code":"A","activity_label":"Native","street_address":"not allowed","source_values":{"contact":"not allowed"}}"#,
        );
        assert_eq!(detail["alternate_names"], json!(["Approved DBA"]));
        assert_eq!(detail["species_slaughtered"]["cattle"], json!(true));
        assert_eq!(detail["source_volume_categories"][0]["code"], json!("2.0"));
        assert_eq!(detail["native_activity_code"], json!("A"));
        assert!(detail.get("street_address").is_none());
        assert!(detail.get("source_values").is_none());
    }

    #[test]
    fn test_release_volume_ranges_use_verified_units_bounds_and_safe_detail() {
        let normalized = r#"{
          "species_slaughtered":{"cattle":false,"poultry":true},
          "source_volume_categories":[
            {"code":"1.0","provenance":"processing_volume_category"}, {"code":"2","provenance":"processing_volume_category"}, {"code":"3","provenance":"processing_volume_category"}, {"code":"4","provenance":"processing_volume_category"}, {"code":"5","provenance":"processing_volume_category"},
            {"code":"1","provenance":"slaughter_volume_category"}, {"code":"2","provenance":"slaughter_volume_category"}, {"code":"3","provenance":"slaughter_volume_category"}, {"code":"4","provenance":"slaughter_volume_category"}, {"code":"5","provenance":"slaughter_volume_category"}, {"code":"6","provenance":"slaughter_volume_category"}
          ]
        }"#;
        let normalized_detail: Value = serde_json::from_str(normalized).unwrap();
        let ranges = fsis_source_volume_ranges("us.fsis", &normalized_detail);
        assert_eq!(ranges.len(), 10);
        assert_eq!(
            ranges.iter().take(5).map(|range| (range["lower"].as_i64(), range["upper"].as_i64())).collect::<Vec<_>>(),
            vec![(None, Some(10_000)), (Some(10_000), Some(100_000)), (Some(100_000), Some(1_000_000)), (Some(1_000_000), Some(10_000_000)), (Some(10_000_000), None)],
        );
        assert_eq!(
            ranges.iter().skip(5).map(|range| (range["lower"].as_i64(), range["upper"].as_i64())).collect::<Vec<_>>(),
            vec![(None, Some(1_000)), (Some(1_000), Some(10_000)), (Some(10_000), Some(100_000)), (Some(100_000), Some(10_000_000)), (Some(10_000_000), None)],
        );
        assert!(ranges.iter().take(5).all(|range| range["unit"] == "pounds" && range["period"] == "month"));
        assert!(ranges.iter().skip(5).all(|range| range["unit"] == "head" && range["period"] == "trailing_360_days"));
        assert!(ranges.iter().all(|range| range["method_version"] == "fsis-mpi-volume-codebook-2026-03-24-v1"));
        assert!(ranges.iter().all(|range| range["source_codebook_url"] == "https://www.govinfo.gov/content/pkg/FR-2026-03-24/pdf/FR-2026-03-24.pdf"));

        let detail = test_release_allowlisted_detail("us.fsis", normalized);
        assert_eq!(detail["species_slaughtered"]["cattle"], json!(false));
        assert_eq!(detail["derived_source_volume_ranges"], json!(ranges));
        assert!(fsis_source_volume_ranges("example.other", &normalized_detail).is_empty());
        assert!(test_release_allowlisted_detail("example.other", normalized)
            .get("derived_source_volume_ranges")
            .is_none());
    }

    #[test]
    fn test_release_detail_allowlists_typed_native_activity_pair_only() {
        let detail = test_release_native_activity_detail(
            r#"["FSIS-01", "ignored"]"#,
            r#"["Native activity", "ignored"]"#,
        );
        assert_eq!(detail["native_activity_code"], json!("FSIS-01"));
        assert_eq!(detail["native_activity_label"], json!("Native activity"));
        assert!(test_release_native_activity_detail(r#"[""]"#, "not-json")
            .as_object()
            .is_some_and(serde_json::Map::is_empty));
    }

    #[test]
    fn aphis_annual_report_detail_parses_typed_multi_species_counts() {
        let report = aphis_annual_report_detail(
            "2025",
            &json!({"Dogs":"12","Cats":3,"Guinea Pigs":"0","Account Name":"not exposed"}),
            vec!["certificate_number".into(), "customer_number".into()],
            false,
        ).unwrap();
        assert_eq!(report.fiscal_year, "2025");
        assert_eq!(report.species_counts, vec![
            AphisAnnualSpeciesCount { species: "Dogs".into(), count: 12 },
            AphisAnnualSpeciesCount { species: "Cats".into(), count: 3 },
            AphisAnnualSpeciesCount { species: "GuineaPigs".into(), count: 0 },
        ]);
        assert_eq!(report.source_url, APHIS_ANNUAL_REPORT_SOURCE_URL);
        let parsed: AphisAnnualReportDetail = serde_json::from_value(json!(report)).unwrap();
        assert_eq!(parsed.safe_provenance.source_id, "us.aphis.annual-reports");
        assert_eq!(parsed.safe_provenance.match_method, "exact_source_identifier");
    }

    #[test]
    fn aphis_annual_report_detail_excludes_malformed_counts_and_missing_exact_match() {
        assert!(aphis_annual_report_detail(
            "2025",
            &json!({"Dogs":"-1","Cats":"not-a-number","Account Name":"never used"}),
            vec!["certificate_number".into()],
            false,
        ).is_none());
        assert!(aphis_annual_report_detail(
            "2025",
            &json!({"Dogs":1,"Account Name":"never used"}),
            Vec::new(),
            false,
        ).is_none());
        assert!(aphis_annual_report_detail(
            "25",
            &json!({"Dogs":1}),
            vec!["certificate_number".into()],
            false,
        ).is_none());
    }

    #[test]
    fn aphis_dated_inspection_source_url_requires_http_and_keeps_only_safe_urls() {
        assert_eq!(aphis_safe_source_url(Some("https://direct.aphis.usda.gov/awa/search/inspection-reports".into())),
            Some("https://direct.aphis.usda.gov/awa/search/inspection-reports".into()));
        assert_eq!(aphis_safe_source_url(Some("file:///private-export.csv".into())), None);
        assert_eq!(aphis_safe_source_url(Some("not a url".into())), None);
    }

    #[test]
    fn aphis_inspection_detail_uses_the_registered_evidence_source_id() {
        let registry: Value = serde_json::from_str(include_str!("../pipeline/source_registry.json")).unwrap();
        assert!(registry.to_string().contains("\"source_id\":\"us.inspections\""));
        assert_eq!(AphisDatedInspectionDetail {
            inspection_date: "2026-02-01".into(), source_url: "https://example.test/inspection".into(),
            safe_provenance: AphisAnnualSafeProvenance { source_id: "us.inspections".into(), evidence_type: "inspections".into(),
                match_method: "exact_source_identifier".into(), matched_identifier_types: vec!["certificate_number".into()], identifier_alias_mapping: None },
        }.safe_provenance.source_id, "us.inspections");
    }

    #[test]
    fn aphis_annual_matching_uses_only_the_versioned_research_registration_certificate_alias() {
        assert_eq!(
            aphis_candidate_native_identifiers(
                r#"{"source_native_ids":{"aphis_license_number":"87-R-0022"},"establishment_id":"aphis-registration:87-R-0022"}"#,
            ),
            (Some("87-R-0022".into()), None, true),
        );
        assert_eq!(
            aphis_candidate_native_identifiers(r#"{"establishment_id":"aphis-registration:87-F-0022"}"#),
            (Some("87-F-0022".into()), None, true),
        );
        assert_eq!(
            aphis_candidate_native_identifiers(
                r#"{"source_native_ids":{"certificate_number":"87-R-0022","customer_number":"2","aphis_license_number":"different-license"}}"#,
            ),
            (Some("87-R-0022".into()), Some("2".into()), false),
        );
        assert_eq!(
            aphis_candidate_native_identifiers(r#"{"source_native_ids":{"aphis_license_number":"87-A-0022"}}"#),
            (None, None, false),
        );
    }

    #[test]
    fn private_candidate_map_identity_versions_projection_bytes() {
        let (etag, cache_key) = private_candidate_map_identity("candidate", "snapshot");
        assert_eq!(etag, "\"candidate-map-v4-snapshot\"");
        assert_eq!(cache_key, "dev-test-candidate-map-v4|candidate|snapshot");
    }

    #[test]
    fn candidate_geometry_keeps_source_points_and_labels_accepted_aphis_mailing_localities() {
        let source = test_release_display_geometry("example.source", "US", "{}", Some(41.0), Some(-72.0), Some("source-provided"), None, None, None);
        assert_eq!(source["geometry_provenance"]["kind"], "source_coordinate");
        let provider = test_release_display_geometry("us.aphis", "US", r#"{"display_location":{"lat":41.0,"long":-72.0,"method":"geoapify_forward","precision":"provider_locality_approximate","provider_status":"accepted","evidence_kind":"provider_derived","provider_queried_at":"2026-10-16T00:00:00Z","coordinate_review_status":"accepted"}}"#, None, None, None, None, None, None);
        assert_eq!(provider["display_precision"], "provider_locality_approximate");
        assert_eq!(provider["source_location_role"], "aphis_mailing_locality");
        assert_eq!(provider["geometry_provenance"]["kind"], "provider_locality");
        assert_eq!(provider["geometry_provenance"]["queried_at"], "2026-10-16T00:00:00Z");
        assert_eq!(provider["geometry_provenance"]["review_status"], "accepted");
        let provider_over_source_coordinate = test_release_display_geometry(
            "us.aphis",
            "US",
            r#"{"display_location":{"lat":41.0,"long":-72.0,"method":"geoapify_forward","precision":"provider_locality_approximate","provider_status":"accepted","evidence_kind":"provider_derived"}}"#,
            Some(40.0),
            Some(-71.0),
            Some("source_reported"),
            None,
            None,
            None,
        );
        assert_eq!(provider_over_source_coordinate["geometry_provenance"]["kind"], "provider_locality");
        assert_eq!(provider_over_source_coordinate["source_location_role"], "aphis_mailing_locality");
        assert_eq!(test_release_display_geometry("us.aphis", "US", r#"{"display_location":{"lat":91,"long":-72,"method":"geoapify_forward","precision":"provider_locality_approximate","provider_status":"accepted","evidence_kind":"provider_derived"}}"#, None, None, None, None, None, None)["display_precision"], "unmapped");
        assert_eq!(test_release_display_geometry("us.aphis", "US", r#"{"display_location":{"lat":41,"long":-72,"method":"geoapify_forward","precision":"provider_locality_approximate","provider_status":"accepted","evidence_kind":"provider_derived"}}"#, None, None, None, Some("country-coordinate-mismatch"), None, None)["display_precision"], "unmapped");
    }

    #[test]
    fn candidate_handlers_merge_accepted_aphis_display_location_consistently() {
        let source = include_str!("lib.rs");
        let merge = "jsonb_build_object('display_location', o.observation->'display_location')";
        let production = source.split("mod v2_api_tests").next().expect("production source");
        assert_eq!(production.matches(merge).count(), 3);
        assert!(source.contains("source.source_id='us.aphis' AND (sr.raw_fields->'normalized' ? 'display_location' OR o.observation ? 'display_location')"));
    }

    #[test]
    fn corrected_candidate_meta_and_filters_are_explicit() {
        let meta = test_release_meta("candidate-release", "official", false, true);
        assert_eq!(meta["private_preview"], json!(true));
        assert_eq!(meta["candidate_only"], json!(true));
        assert_eq!(meta["test_only"], json!(false));
        assert_eq!(meta["release_id"], json!("candidate-release"));

        let fixture_meta = test_release_meta("fixture-release", "official", true, false);
        assert_eq!(fixture_meta["test_only"], json!(true));
        assert_eq!(fixture_meta["candidate_only"], json!(false));

        let params: DevTestReleaseLocationParams = serde_json::from_value(json!({
            "q": "100%_literal",
            "source_id": "us.fsis",
            "cursor": "00000000-0000-0000-0000-000000000001"
        }))
        .unwrap();
        assert_eq!(params.q.as_deref(), Some("100%_literal"));
        assert_eq!(params.source_id.as_deref(), Some("us.fsis"));
        assert!(params.cursor.is_some());
    }

    #[test]
    fn candidate_list_counts_one_gated_snapshot_before_cursor_pagination() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("pub async fn get_dev_test_release_locations_handler")
            .nth(1)
            .and_then(|rest| rest.split("pub async fn get_dev_test_release_location_detail_handler").next())
            .expect("candidate list handler");
        let matched = handler
            .find("WITH matched AS MATERIALIZED")
            .expect("one release-scoped eligibility snapshot");
        let count = handler
            .find("SELECT count(*)::bigint AS total_count FROM matched")
            .expect("total count from snapshot");
        let cursor = handler
            .find("WHERE ($7::uuid IS NULL OR facility_id > $7)")
            .expect("cursor is applied after the snapshot");
        assert!(matched < count && count < cursor);
        assert!(handler.contains("COALESCE(review.privacy_screening_status,'pending') <> 'failed'"));
        assert!(handler.contains("COALESCE(review.factual_review_status,'unreviewed') <> 'rejected'"));
        assert!(handler.contains("in_default_map_scope', '') <> 'false'"));
        assert!(handler.contains("NOT EXISTS (SELECT 1 FROM uec.public_access_restricted"));
        assert!(handler.contains("SET LOCAL max_parallel_workers_per_gather = 0"));
        assert!(handler.contains(".read_only(true)"));
        assert!(!handler.contains("count(DISTINCT f.facility_id)::bigint"));
    }

    #[test]
    fn candidate_facets_use_the_same_read_only_serial_capacity_guard() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("pub async fn get_dev_test_release_facets_handler")
            .nth(1)
            .expect("candidate facets handler");
        assert!(handler.contains(".read_only(true)"));
        assert!(handler.contains("SET LOCAL max_parallel_workers_per_gather = 0"));
        assert!(handler.contains("log_test_release_query_error(\"candidate_facets\", &error)"));
        assert!(handler.contains("WITH matched AS MATERIALIZED"));
        assert!(handler.contains("COALESCE(sr.raw_fields->'normalized'->>'in_default_map_scope','') <> 'false'"));
        assert!(handler.contains("SELECT dimension, value, label, count FROM facet_counts"));
        assert!(!handler.contains("let rows=match transaction.query"));
    }

    #[test]
    fn ordinary_public_list_counts_the_eligible_snapshot_before_cursor_pagination() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("pub async fn get_v2_locations_handler")
            .nth(1)
            .and_then(|rest| rest.split("pub async fn get_v2_location_detail_handler").next())
            .expect("public locations handler");
        let filtered = handler
            .find("filtered AS MATERIALIZED")
            .expect("one eligible public snapshot");
        let total = handler
            .find("SELECT count(*)::bigint AS total_count FROM filtered")
            .expect("exact total from that snapshot");
        let cursor = handler
            .find("WHERE ($16::uuid IS NULL OR facility_id > $16)")
            .expect("cursor applied only to the selected page");
        assert!(filtered < total && total < cursor);
        assert!(handler.contains("LEFT JOIN page ON TRUE"));
        assert!(handler.contains("page.total_count"));
        assert!(handler.contains("LEFT JOIN LATERAL ("));
        assert!(handler.contains("SELECT eligible.*"));
        assert!(handler.contains("eligible.facility_id = page.facility_id"));
        assert!(handler.contains("eligible.observation_id = page.observation_id"));
    }

    #[test]
    fn ordinary_search_uses_trigram_candidates_and_keeps_legacy_fallback() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("pub async fn get_v2_locations_handler")
            .nth(1)
            .and_then(|rest| rest.split("pub async fn get_v2_location_detail_handler").next())
            .expect("public locations handler");
        let search_match_builder = source
            .split("fn v2_public_legacy_search_predicate")
            .nth(1)
            .and_then(|rest| rest.split("pub async fn get_v2_locations_handler").next())
            .expect("public search candidate CTE builder");

        assert!(handler.contains("if search_text.is_some()"));
        assert!(handler.contains("if record_id_search.is_some()"));
        assert!(handler.contains("stored.facility_id = $8::text::uuid"));
        assert!(handler.contains("v2_public_search_matches_cte(\"$8\")"));
        assert!(handler.contains("\"search_matches\""));
        assert!(handler.contains("FROM {matches_relation} matches"));
        assert!(handler.contains("assignment.primary_key = ANY($20::text[])"));
        assert!(search_match_builder.contains("search_matches AS MATERIALIZED"));
        assert!(search_match_builder.contains("stored.public_search_text <> ''"));
        assert!(search_match_builder.contains("stored.public_search_text ILIKE '%' || {search_parameter} || '%'"));
        assert!(search_match_builder.contains("legacy.public_search_text = ''"));
        assert!(search_match_builder.contains("lower(concat_ws(' ', {row}.canonical_name"));
        assert!(search_match_builder.contains("assignment.leaf_label, assignment.source_code"));
        assert!(handler.contains("AND candidate.observation_id = matches.observation_id"));
        assert!(handler.contains("LIMIT 1"));
        assert!(handler.contains("SELECT count(*)::bigint AS total_count FROM filtered"));
        assert!(handler.contains("WHERE ($16::uuid IS NULL OR facility_id > $16)"));
    }

    #[test]
    fn candidate_detail_geometry_uses_map_precision_without_upgrading_coordinates() {
        let source = include_str!("lib.rs");
        let helper = source
            .split("async fn test_release_detail_display_geometry")
            .nth(1)
            .and_then(|rest| rest.split("pub async fn get_dev_test_release_location_detail_handler").next())
            .expect("candidate detail geometry helper");
        assert!(helper.contains("o.coordinate_review_status IS DISTINCT FROM 'country-coordinate-mismatch'"));
        assert!(helper.contains("COALESCE(o.coordinate_precision, 'source_reported')"));
        assert!(helper.contains("BETWEEN -90 AND 90"));
        assert!(helper.contains("BETWEEN -180 AND 180"));
        assert!(helper.contains("jsonb_build_object('kind','source_coordinate','method','source_coordinate'"));
        assert!(helper.contains("jsonb_build_object('kind','unmapped')"));
        assert!(helper.contains("JOIN uec.sources source ON source.source_id=sr.source_id"));
        assert!(helper.contains("log_test_release_query_error(\"candidate_location_detail_geometry\", &error)"));
    }

    #[test]
    fn candidate_filter_keys_reject_empty_or_noncanonical_values() {
        let valid: DevTestReleaseLocationParams = serde_json::from_value(json!({
            "country_code":"US,CA",
            "category":"slaughter,processing_and_preparation",
            "source_id":"us.fsis,ca.cfian",
            "activity":"us.fsis:FSIS%20A%2FB%3AC%2CD%25",
            "q":"needle"
        })).unwrap();
        assert_eq!(test_release_filter_error(&valid), None);

        for invalid in [
            json!({"country_code":"US,"}),
            json!({"category":""}),
            json!({"source_id":"Us.fsis"}),
            json!({"activity":"us.fsis:space here"}),
            json!({"activity":"us.fsis:%2f"}),
            json!({"q":"   "}),
        ] {
            let params: DevTestReleaseLocationParams = serde_json::from_value(invalid).unwrap();
            assert!(test_release_filter_error(&params).is_some());
        }
    }

    #[test]
    fn candidate_facet_aggregate_preserves_taxonomy_and_activity_label_contracts() {
        let categories = test_release_category_keys(
            "slaughter",
            r#"{"activity_categories":["processing","slaughter"]}"#,
        );
        assert_eq!(categories, vec!["processing_and_preparation", "slaughter"]);
        let source = include_str!("lib.rs");
        let handler = source
            .split("pub async fn get_dev_test_release_facets_handler")
            .nth(1)
            .expect("candidate facets handler");
        assert!(handler.contains("CASE value WHEN 'processing' THEN 'processing_and_preparation'"));
        assert!(handler.contains("SELECT DISTINCT facility_id"));
        assert!(handler.contains("activity_labels ->> ((ordinality - 1)::integer)"));
        assert!(handler.contains("COALESCE(NULLIF(btrim(activity_labels"));
        assert!(handler.contains("UNION ALL SELECT 'activity', value, min(label), count(*)::bigint FROM activity_values GROUP BY value"));
    }

    #[tokio::test]
    async fn v2_default_and_opt_in_profiles_remain_empty_until_promotion() {
        if std::env::var_os("UEC_DATABASE_URL").is_none() {
            return;
        }
        for uri in [
            "/api/v2/locations?country_code=ZZ",
            "/api/v2/locations?country_code=ZZ&category=logistics_and_storage",
            "/api/v2/locations?country_code=ZZ&category=retail_and_prepared_food&display_precision=exact",
            "/api/v2/locations?country_code=ZZ&lifecycle_status=explicitly_closed",
        ] {
            let response = Router::new()
                .route(
                    "/api/v2/locations",
                    axum::routing::get(get_v2_locations_handler),
                )
                .with_state(test_state().await)
                .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
            assert!(json["data"].as_array().unwrap().is_empty());
        }
    }

    #[tokio::test]
    async fn v2_response_cannot_contain_raw_evidence_fields() {
        if std::env::var_os("UEC_DATABASE_URL").is_none() {
            return;
        }
        let response = Router::new()
            .route(
                "/api/v2/locations",
                axum::routing::get(get_v2_locations_handler),
            )
            .with_state(test_state().await)
            .oneshot(
                Request::builder()
                    .uri("/api/v2/locations?country_code=DK")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let text = String::from_utf8(body.to_vec()).unwrap();
        for forbidden in ["raw_fields", "street_address", "phone", "private_address"] {
            assert!(
                !text.contains(forbidden),
                "public response contained forbidden field {forbidden}"
            );
        }
    }

    #[tokio::test]
    async fn v2_handles_concurrent_requests_through_shared_pool() {
        if std::env::var_os("UEC_DATABASE_URL").is_none() {
            return;
        }
        let state = test_state().await;
        let router = Router::new()
            .route(
                "/api/v2/locations",
                axum::routing::get(get_v2_locations_handler),
            )
            .with_state(state);
        let requests = (0..12).map(|_| {
            let router = router.clone();
            async move {
                router
                    .oneshot(
                        Request::builder()
                            .uri("/api/v2/locations?country_code=DK&limit=1")
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap()
                    .status()
            }
        });
        let statuses = futures_util::future::join_all(requests).await;
        assert!(statuses.iter().all(|status| *status == StatusCode::OK));
    }

    #[test]
    fn v2_schema_serializes_history_and_lifecycle_fields() {
        let item = V2Location {
            facility_id: uuid::Uuid::nil(),
            canonical_name: Some("Example".into()),
            country_code: "DK".into(),
            city: Some("Testby".into()),
            category: "slaughter".into(),
            taxonomy_display_category: "slaughter".into(),
            taxonomy_primary_categories: vec!["slaughter".into()],
            taxonomy_leaf_activities: json!([]),
            taxonomy_assignments: json!([]),
            publication_profile: "official".into(),
            factual_review_status: "reviewed".into(),
            privacy_screening_status: "passed".into(),
            project_approval: "approved".into(),
            reviewer_role: Some("maintainer".into()),
            publication_warning: None,
            display_precision: "city".into(),
            geometry_provenance: json!({"origin":"city_reference","method":"city_reference"}),
            latitude: Some(55.0),
            longitude: Some(10.0),
            first_observed_at: None,
            last_observed_at: None,
            observation_count: Some(2),
            lifecycle_status: "active_observed".into(),
            source_type: "official".into(),
            source_rights_status: "attribution_required".into(),
            provenance_source: None,
            release_id: "test".into(),
            release_ruleset_version: "test".into(),
            provenance_source_id: "test".into(),
            provenance_source_name: "test".into(),
            provenance_source_url: "https://example.invalid".into(),
            provenance_retrieved_at: chrono::Utc::now(),
            search_match: None,
            search_match_detail: None,
        };
        let json = serde_json::to_value(item).unwrap();
        assert_eq!(json["display_precision"], "city");
        assert_eq!(json["geometry_provenance"]["origin"], "city_reference");
        assert_eq!(json["observation_count"], 2);
        assert_eq!(json["lifecycle_status"], "active_observed");
        assert_eq!(json["source_type"], "official");
        assert_eq!(json["source_rights_status"], "attribution_required");
        assert_eq!(json["category"], "slaughter");
        assert_eq!(json["taxonomy_display_category"], "slaughter");
        assert_eq!(json["taxonomy_primary_categories"][0], "slaughter");
        assert_eq!(json["publication_profile"], "official");
    }

    #[test]
    fn community_export_labels_screened_unreviewed_claims_in_every_row() {
        let row = V2ExportRow {
            facility_id: uuid::Uuid::nil(),
            canonical_name: Some("Synthetic claim".into()),
            country_code: "DK".into(),
            city: Some("Testby".into()),
            category: "slaughter".into(),
            display_precision: "city".into(),
            geometry_provenance: "{\"origin\":\"city_reference\"}".into(),
            factual_review_status: "unreviewed".into(),
            privacy_screening_status: "passed".into(),
            project_approval: "pending".into(),
            reviewer_role: None,
            source_type: "user_submitted".into(),
            provenance_source_id: "synthetic.community".into(),
            provenance_source_name: "Synthetic source".into(),
            provenance_source_url: "https://example.invalid/community".into(),
            provenance_retrieved_at: chrono::Utc::now(),
            source_rights_status: "attribution_required".into(),
            release_id: "synthetic-release".into(),
            release_profile: "community".into(),
            profile_notice: export_profile_notice("community").into(),
            publication_warning: export_publication_warning("community", "unreviewed"),
            manifest_sha256: "synthetic-hash".into(),
        };
        let mut writer = csv::Writer::from_writer(Vec::new());
        writer.serialize(row).unwrap();
        let bytes = writer.into_inner().unwrap();
        let mut reader = csv::Reader::from_reader(bytes.as_slice());
        let headers = reader.headers().unwrap().clone();
        let fields = reader.records().next().unwrap().unwrap();
        let value = |name: &str| {
            fields
                .get(headers.iter().position(|h| h == name).unwrap())
                .unwrap()
        };
        assert_eq!(value("release_profile"), "community");
        assert_eq!(value("factual_review_status"), "unreviewed");
        assert_eq!(value("privacy_screening_status"), "passed");
        assert_eq!(value("project_approval"), "pending");
        assert_eq!(value("publication_warning"), UNREVIEWED_COMMUNITY_WARNING);
        assert_eq!(value("profile_notice"), COMMUNITY_EXPORT_NOTICE);
        assert_eq!(value("source_rights_status"), "attribution_required");
        assert!(export_publication_warning("official", "unreviewed").is_none());
        assert!(export_publication_warning("community", "reviewed").is_none());
    }
}

pub async fn get_aphis_reports_handler() -> impl IntoResponse {
    match CACHED_APHIS.as_ref() {
        Ok(reports) => Json(reports.clone()).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to read APHIS data: {}", e),
        )
            .into_response(),
    }
}

pub async fn get_inspection_reports_handler() -> impl IntoResponse {
    match CACHED_INSPECTION.as_ref() {
        Ok(reports) => Json(reports.clone()).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to read inspection reports data: {}", e),
        )
            .into_response(),
    }
}

fn parse_all_locations() -> Result<Vec<LocationResponse>, Box<dyn Error>> {
    let mut locations = Vec::new();

    println!("[DEBUG] Starting to parse all locations...");
    println!("[DEBUG] Available directories:");
    for locale_dir in DATA_DIR.dirs() {
        let dir_name = locale_dir
            .path()
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        println!("[DEBUG]   - {}", dir_name);
    }

    for locale_dir in DATA_DIR.dirs() {
        let dir_name = locale_dir
            .path()
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();

        let csv_path = format!("{}/locations.csv", dir_name);
        println!("[DEBUG] Looking for: {}", csv_path);
        if let Some(csv_data) = DATA_DIR.get_file(&csv_path) {
            println!("[DEBUG] Found CSV file for country: {}", dir_name);
            let mut reader = csv::Reader::from_reader(csv_data.contents());
            let mut country_count = 0;

            for (idx, result) in reader.deserialize().enumerate() {
                match result {
                    Ok(record) => {
                        let record: Location = record;
                        let animals_slaughtered = get_slaughtered_animals(&record);
                        let animals_processed = get_processed_animals(&record);
                        locations.push(LocationResponse {
                            country: dir_name.clone(),
                            establishment_id: record.establishment_id,
                            establishment_name: record.establishment_name,
                            latitude: record.latitude,
                            longitude: record.longitude,
                            r#type: record.activities,
                            state: record.state,
                            city: record.city,
                            street: record.street,
                            zip: record.zip,
                            slaughter: record.slaughter,
                            animals_slaughtered,
                            dbas: record.dbas,
                            phone: record.phone,
                            slaughter_volume_category: record.slaughter_volume_category,
                            processing_volume_category: record.processing_volume_category,
                            animals_processed,
                            grant_date: record.grant_date,
                        });
                        country_count += 1;
                    }
                    Err(e) => {
                        println!(
                            "[ERROR] Failed to deserialize row {} in {}: {}",
                            idx, dir_name, e
                        );
                        return Err(Box::new(e));
                    }
                }
            }
            println!(
                "[DEBUG] Parsed {} records from country: {}",
                country_count, dir_name
            );
        } else {
            println!("[WARN] CSV file not found: {}", csv_path);
        }
    }
    println!("[DEBUG] Total locations parsed: {}", locations.len());
    Ok(locations)
}

fn parse_aphis_reports() -> Result<Vec<AphisReport>, Box<dyn Error>> {
    // Legacy development-only data must never become a compile-time input to
    // the production image.  The production router excludes this handler;
    // local legacy preview still loads the checked-out fixture at runtime.
    let csv_data = std::fs::read_to_string("static_data/us/aphis_data_final.csv")?;
    let mut reader = csv::Reader::from_reader(csv_data.as_bytes());

    let mut reports = Vec::new();
    for mut record in reader.deserialize::<AphisReport>().flatten() {
        record.animals_tested = Some(get_tested_animals(&record));
        reports.push(record);
    }
    Ok(reports)
}

fn parse_inspection_reports() -> Result<Vec<InspectionReport>, Box<dyn Error>> {
    let csv_data = std::fs::read_to_string("static_data/us/inspection_reports.csv")?;
    let mut reader = csv::Reader::from_reader(csv_data.as_bytes());

    let mut reports = Vec::new();
    for result in reader.deserialize() {
        let record: InspectionReport = result?;
        reports.push(record);
    }
    Ok(reports)
}

#[derive(Deserialize)]
pub struct LocationParams {
    country_code: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
struct LocationResponse {
    country: String,
    establishment_id: String,
    establishment_name: String,
    latitude: f64,
    longitude: f64,
    #[serde(rename = "type")]
    r#type: String,
    state: String,
    city: String,
    street: String,
    zip: String,
    slaughter: String,
    animals_slaughtered: String,
    animals_processed: String,
    slaughter_volume_category: String,
    processing_volume_category: String,
    dbas: String,
    phone: String,
    grant_date: String,
}

// =============================================================================
// APHIS Direct Query Proxy
// =============================================================================

struct AphisContext {
    fwuid: String,
    loaded_version: String,
    fetched_at: Instant,
}

static APHIS_HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| reqwest::Client::new());
static APHIS_CONTEXT_CACHE: Lazy<Mutex<Option<AphisContext>>> = Lazy::new(|| Mutex::new(None));
const APHIS_CONTEXT_TTL_SECS: u64 = 4 * 3600;
static APHIS_PUBLIC_REPORT_LINK_CACHE: Lazy<Mutex<HashMap<String, (Instant, AphisPublicReportPage)>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static APHIS_PUBLIC_REPORT_QUERY_LIMITER: Lazy<tokio::sync::Semaphore> =
    Lazy::new(|| tokio::sync::Semaphore::new(2));
const APHIS_PUBLIC_REPORT_LINK_TTL_SECS: u64 = 300;
const APHIS_PUBLIC_REPORT_PAGE_MAX: i64 = 100;
const APHIS_PUBLIC_HISTORY_CURSOR_MARKER: &[u8; 4] = b"APH1";
const APHIS_PUBLIC_HISTORY_MAX_PAGE: u32 = u16::MAX as u32;

async fn bounded_aphis_response_bytes(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, String> {
    if response.content_length().is_some_and(|length| length > max_bytes as u64) {
        return Err("APHIS response exceeded its byte limit".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "APHIS response read failed")? {
        if body.len().saturating_add(chunk.len()) > max_bytes {
            return Err("APHIS response exceeded its byte limit".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut result = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                result.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        result.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&result).into_owned()
}

async fn fetch_aphis_context() -> Result<AphisContext, String> {
    let response = APHIS_HTTP_CLIENT
        .get("https://aphis.my.site.com/PublicSearchTool/s/annual-reports")
        .header("User-Agent", "Mozilla/5.0")
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|_| "APHIS page fetch failed")?;
    if !response.status().is_success() { return Err("APHIS page fetch failed".into()); }
    let html = String::from_utf8_lossy(&bounded_aphis_response_bytes(response, 2_000_000).await?).into_owned();

    let inline_pos = html
        .find("/inline.js")
        .ok_or("inline.js not found in APHIS page")?;
    let l_marker = "/sfsites/l/";
    let l_pos = html[..inline_pos]
        .rfind(l_marker)
        .ok_or("sfsites/l/ not found before inline.js in APHIS page")?;
    let encoded_json = &html[l_pos + l_marker.len()..inline_pos];
    let decoded = percent_decode(encoded_json);

    let ctx_json: Value = serde_json::from_str(&decoded)
        .map_err(|e| format!("Failed to parse APHIS context JSON: {}", e))?;

    let fwuid = ctx_json["fwuid"]
        .as_str()
        .ok_or("fwuid not found in APHIS context")?
        .to_string();

    let loaded_version = ctx_json["loaded"]
        .get("APPLICATION@markup://siteforce:communityApp")
        .and_then(|v| v.as_str())
        .ok_or("loaded version not found in APHIS context")?
        .to_string();

    Ok(AphisContext {
        fwuid,
        loaded_version,
        fetched_at: Instant::now(),
    })
}

async fn get_or_refresh_aphis_context(force: bool) -> Result<(String, String), String> {
    {
        let guard = APHIS_CONTEXT_CACHE.lock().await;
        if !force {
            if let Some(ref ctx) = *guard {
                if ctx.fetched_at.elapsed() < Duration::from_secs(APHIS_CONTEXT_TTL_SECS) {
                    return Ok((ctx.fwuid.clone(), ctx.loaded_version.clone()));
                }
            }
        }
    }
    let new_ctx = fetch_aphis_context().await?;
    let result = (new_ctx.fwuid.clone(), new_ctx.loaded_version.clone());
    let mut guard = APHIS_CONTEXT_CACHE.lock().await;
    *guard = Some(new_ctx);
    Ok(result)
}

fn build_ar_message(cert_num: &str, index: i64, number_of_rows: i64) -> Value {
    json!({
        "actions": [{
            "id": "185;a",
            "descriptor": "apex://EFL_PSTController/ACTION$doARSearch",
            "callingDescriptor": "markup://c:EFL_PSTSearchResults",
            "params": {
                "searchCriteria": {
                    "certNumber": cert_num,
                    "index": index,
                    "numberOfRows": number_of_rows,
                    "isARSearch": true
                },
                "parentId": null,
                "getCount": true,
                "hasException": false,
                "hasColE": false
            },
            "version": null
        }]
    })
}

fn build_ir_message(cert_num: &str, index: i64, number_of_rows: i64) -> Value {
    json!({
        "actions": [{
            "id": "185;a",
            "descriptor": "apex://EFL_PSTController/ACTION$doIRSearch_UI",
            "callingDescriptor": "markup://c:EFL_PSTSearchResults",
            "params": {
                "searchCriteria": {
                    "certNumber": cert_num,
                    "index": index,
                    "numberOfRows": number_of_rows
                },
                "parentId": null,
                "hasTeachableMoments": false,
                "getCount": true,
                "irFilterCriteria": null
            },
            "version": null
        }]
    })
}

async fn call_aphis_api(
    fwuid: &str,
    loaded_version: &str,
    message: Value,
    action_name: &str,
    page_uri: &str,
) -> Result<Value, String> {
    let aura_context = json!({
        "mode": "PROD",
        "fwuid": fwuid,
        "app": "siteforce:communityApp",
        "loaded": {
            "APPLICATION@markup://siteforce:communityApp": loaded_version
        },
        "dn": [],
        "globals": {},
        "uad": true
    });

    let url = format!(
        "https://aphis.my.site.com/PublicSearchTool/s/sfsites/aura?r=1&other.EFL_PST.{}=1",
        action_name
    );

    let message_str = message.to_string();
    let context_str = aura_context.to_string();

    let resp = APHIS_HTTP_CLIENT
        .post(&url)
        .timeout(Duration::from_secs(12))
        .form(&[
            ("message", message_str.as_str()),
            ("aura.context", context_str.as_str()),
            ("aura.pageURI", page_uri),
            ("aura.token", "undefined"),
        ])
        .send()
        .await
        .map_err(|_| "APHIS API call failed")?;
    if !resp.status().is_success() { return Err("APHIS API call failed".into()); }
    let bytes = bounded_aphis_response_bytes(resp, 1_000_000).await?;
    let body: Value = serde_json::from_slice(&bytes)
        .map_err(|_| "APHIS API response parse failed")?;

    Ok(body)
}

#[derive(Debug, Deserialize)]
pub struct AphisReportLinkParams {
    pub profile: Option<String>,
    pub release_id: Option<String>,
    pub kind: Option<String>,
    pub cursor: Option<uuid::Uuid>,
    pub limit: Option<i64>,
}

fn no_store_response(mut response: Response<axum::body::Body>) -> Response<axum::body::Body> {
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    response
}

fn aphis_report_link_error(status: StatusCode, code: &'static str, message: &'static str) -> Response<axum::body::Body> {
    no_store_response(v2_error(status, code, message))
}

fn safe_aphis_salesforce_download(url: &reqwest::Url) -> bool {
    if !matches!(url.path(), "/sfc/dist/version/download" | "/sfc/dist/version/download/")
        || url.fragment().is_some()
    {
        return false;
    }
    let mut query = HashMap::new();
    for (name, value) in url.query_pairs() {
        if query.insert(name.into_owned(), value.into_owned()).is_some() {
            return false;
        }
    }
    if query.len() != 4 || !["asPdf", "d", "ids", "oid"].iter().all(|key| query.contains_key(*key)) {
        return false;
    }
    let valid_salesforce_id = |value: &str| {
        matches!(value.len(), 15 | 18) && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
    };
    valid_salesforce_id(&query["oid"])
        && valid_salesforce_id(&query["ids"])
        && matches!(query["asPdf"].as_str(), "true" | "false")
        && !query["d"].is_empty()
        && query["d"].len() <= 512
        && query["d"].bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'~' | b'/' | b'-')
        })
}

fn safe_aphis_report_document_url(value: Option<&Value>) -> Option<String> {
    let value = value?.as_str()?;
    if value.len() > 2048 { return None; }
    let url = reqwest::Url::parse(value).ok()?;
    let host = url.host_str()?;
    let official_host = matches!(host,
        "aphis.my.site.com" | "direct.aphis.usda.gov" | "www.aphis.usda.gov" | "efile.aphis.usda.gov" | "aphis.file.force.com");
    let salesforce_document = host == "aphis.file.force.com" && safe_aphis_salesforce_download(&url);
    let path = url.path();
    let apis_report_detail = path.starts_with("/PublicSearchTool/s/annual-report/")
        || path == "/PublicSearchTool/s/annual-report"
        || path.starts_with("/PublicSearchTool/s/inspection-report/")
        || path == "/PublicSearchTool/s/inspection-report";
    let official_document_path = apis_report_detail
        || (path.starts_with("/awa/") && path.to_ascii_lowercase().ends_with(".pdf"))
        || (path.starts_with("/sites/") && path.to_ascii_lowercase().ends_with(".pdf"))
        || (path.starts_with("/efile/") && path.to_ascii_lowercase().ends_with(".pdf"))
        || salesforce_document;
    (url.scheme() == "https" && official_host && official_document_path
        && url.username().is_empty() && url.password().is_none() && url.port().is_none())
        .then(|| value.to_owned())
}

fn aphis_public_link_row(value: &Value, kind: &str) -> Option<Value> {
    let object = value.as_object()?;
    let mut row = serde_json::Map::new();
    if kind == "annual_reports" {
        let year = object.get("year").or_else(|| object.get("Year"))?;
        let period = match year {
            Value::String(text) if text.len() == 4 && text.bytes().all(|b| b.is_ascii_digit()) => text.clone(),
            Value::Number(number) => number.to_string(),
            _ => return None,
        };
        if period.len() != 4 || !period.bytes().all(|b| b.is_ascii_digit()) { return None; }
        row.insert("event_period".into(), json!(period));
        row.insert("report_url".into(), json!(safe_aphis_report_document_url(object.get("reportLink"))));
        row.insert("column_e_url".into(), json!(safe_aphis_report_document_url(object.get("columnELink"))));
    } else {
        let date = object.get("inspectionDate").or_else(|| object.get("date"))?.as_str()?;
        if chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err() { return None; }
        row.insert("event_date".into(), json!(date));
        row.insert("report_url".into(), json!(safe_aphis_report_document_url(object.get("reportLink"))));
        row.insert("column_e_url".into(), Value::Null);
    }
    Some(Value::Object(row))
}

fn aphis_public_link_for_approved_reference<'a>(
    rows: &'a [AphisPublicReportCandidate], kind: &str, event_date: Option<&str>, event_period: Option<&str>,
) -> Option<&'a Value> {
    rows.iter().find(|candidate| {
        let row = &candidate.link;
        if kind == "annual_reports" {
            row.get("event_period").and_then(Value::as_str) == event_period
        } else {
            row.get("event_date").and_then(Value::as_str) == event_date
        }
    }).map(|candidate| &candidate.link)
}

#[derive(Clone)]
struct AphisPublicReportCandidate { link: Value }

#[derive(Clone)]
struct AphisPublicReportPage { candidates: Vec<AphisPublicReportCandidate>, has_more: bool }

fn aphis_public_history_cursor(page_index: u32) -> uuid::Uuid {
    let mut bytes = [0_u8; 16];
    bytes[..4].copy_from_slice(APHIS_PUBLIC_HISTORY_CURSOR_MARKER);
    bytes[4..6].copy_from_slice(&(page_index.min(APHIS_PUBLIC_HISTORY_MAX_PAGE) as u16).to_be_bytes());
    bytes[6] = 0x40;
    bytes[8] = 0x80;
    uuid::Uuid::from_bytes(bytes)
}

fn aphis_public_history_cursor_page(cursor: uuid::Uuid) -> Option<u32> {
    let bytes = cursor.as_bytes();
    (&bytes[..4] == APHIS_PUBLIC_HISTORY_CURSOR_MARKER)
        .then(|| u16::from_be_bytes(bytes[4..6].try_into().expect("fixed cursor width")) as u32)
}

fn aphis_public_history_reference_id(
    release_id: &str, facility_id: uuid::Uuid, kind: &str, event_key: &str,
) -> uuid::Uuid {
    let digest = Sha256::digest(format!("aphis-public-history-v1\0{release_id}\0{facility_id}\0{kind}\0{event_key}").as_bytes());
    let mut bytes = [0_u8; 16];
    bytes.copy_from_slice(&digest[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    uuid::Uuid::from_bytes(bytes)
}

fn aphis_recovered_public_report_link(
    event: &Value, kind: &str, release_id: &str, facility_id: uuid::Uuid,
) -> Option<Value> {
    // `AphisPublicReportCandidate::link` is already the sanitized projection
    // from `aphis_public_link_row`; do not feed it through the raw-source
    // normalizer a second time (which expects upstream field names).
    if kind == "annual_reports" {
        let period = event.get("event_period").and_then(Value::as_str)?;
        if period.len() != 4 || !period.bytes().all(|byte| byte.is_ascii_digit()) { return None; }
    } else if kind == "inspections" {
        let date = event.get("event_date").and_then(Value::as_str)?;
        if chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err() { return None; }
    } else { return None; }
    let has_document = event.get("report_url").is_some_and(|value| !value.is_null())
        || event.get("column_e_url").is_some_and(|value| !value.is_null());
    if !has_document { return None; }
    let event_date = event.get("event_date").and_then(Value::as_str);
    let event_period = event.get("event_period").and_then(Value::as_str);
    let event_key = event_date.or(event_period)?;
    let reference_id = aphis_public_history_reference_id(release_id, facility_id, kind, event_key);
    let (source_id, source_url) = if kind == "annual_reports" {
        ("us.aphis.annual-reports", APHIS_ANNUAL_REPORT_SOURCE_URL)
    } else {
        ("us.inspections", "https://direct.aphis.usda.gov/awa/search/inspection-reports")
    };
    Some(json!({
        "reference_id":reference_id,"source_id":source_id,"evidence_type":kind,
        "event_date":event_date,"event_period":event_period,"source_url":source_url,
        "report_url":event.get("report_url").cloned().unwrap_or(Value::Null),
        "column_e_url":event.get("column_e_url").cloned().unwrap_or(Value::Null),
        "reference_origin":"source_history_recovery",
        "match_method":"exact_release_source_identifier"
    }))
}

fn aphis_approved_public_report_link(
    reference_id: uuid::Uuid, kind: &str, event_date: Option<String>, event_period: Option<String>,
    source: &[AphisPublicReportCandidate],
) -> Value {
    let found = aphis_public_link_for_approved_reference(source, kind, event_date.as_deref(), event_period.as_deref());
    let (source_id, source_url) = if kind == "annual_reports" {
        ("us.aphis.annual-reports", APHIS_ANNUAL_REPORT_SOURCE_URL)
    } else {
        ("us.inspections", "https://direct.aphis.usda.gov/awa/search/inspection-reports")
    };
    json!({
        "reference_id":reference_id,"source_id":source_id,"evidence_type":kind,
        "event_date":event_date,"event_period":event_period,"source_url":source_url,
        "report_url":found.and_then(|row| row.get("report_url")).cloned().unwrap_or(Value::Null),
        "column_e_url":found.and_then(|row| row.get("column_e_url")).cloned().unwrap_or(Value::Null),
        "reference_origin":"release_approved_evidence",
        "match_method":"exact_source_identifier"
    })
}

#[derive(Debug)]
enum AphisPublicReportLinkError { Busy, Source }

async fn aphis_public_report_links(certificate: &str, kind: &str, index: i64, limit: i64) -> Result<AphisPublicReportPage, AphisPublicReportLinkError> {
    let digest = Sha256::digest(format!("{kind}\0{certificate}\0{index}\0{limit}").as_bytes());
    let cache_key = format!("{kind}:{digest:x}");
    {
        let cache = APHIS_PUBLIC_REPORT_LINK_CACHE.lock().await;
        if let Some((created, page)) = cache.get(&cache_key) {
            if created.elapsed() < Duration::from_secs(APHIS_PUBLIC_REPORT_LINK_TTL_SECS) {
                return Ok(page.clone());
            }
        }
    }
    let _permit = APHIS_PUBLIC_REPORT_QUERY_LIMITER.try_acquire().map_err(|_| AphisPublicReportLinkError::Busy)?;
    let annual = kind == "annual_reports";
    let action = if annual { "doARSearch" } else { "doIRSearch_UI" };
    let page = if annual { "/PublicSearchTool/s/annual-reports" } else { "/PublicSearchTool/s/inspection-reports" };
    let message = if annual { build_ar_message(certificate, index, limit) } else { build_ir_message(certificate, index, limit) };
    let (fwuid, loaded) = get_or_refresh_aphis_context(false).await.map_err(|_| AphisPublicReportLinkError::Source)?;
    let mut body = call_aphis_api(&fwuid, &loaded, message.clone(), action, page).await.map_err(|_| AphisPublicReportLinkError::Source)?;
    if body["actions"][0]["state"].as_str() != Some("SUCCESS") {
        let (fwuid, loaded) = get_or_refresh_aphis_context(true).await.map_err(|_| AphisPublicReportLinkError::Source)?;
        body = call_aphis_api(&fwuid, &loaded, message, action, page).await.map_err(|_| AphisPublicReportLinkError::Source)?;
    }
    if body["actions"][0]["state"].as_str() != Some("SUCCESS") { return Err(AphisPublicReportLinkError::Source); }
    let results = body["actions"][0]["returnValue"]["results"].as_array().ok_or(AphisPublicReportLinkError::Source)?;
    let has_more = body["actions"][0]["returnValue"]["totalCount"].as_i64()
        .map(|total| total > index.saturating_add(1).saturating_mul(limit))
        .unwrap_or_else(|| results.len() as i64 == limit);
    let candidates = results.iter().take(limit.max(0) as usize)
        .filter_map(|row| aphis_public_link_row(row, kind)
            .map(|link| AphisPublicReportCandidate { link }))
        .collect::<Vec<_>>();
    let page = AphisPublicReportPage { candidates, has_more };
    let mut cache = APHIS_PUBLIC_REPORT_LINK_CACHE.lock().await;
    if cache.len() >= 128 { cache.clear(); }
    cache.insert(cache_key, (Instant::now(), page.clone()));
    Ok(page)
}

/// Resolve release-approved references and recover additional historical
/// document links from APHIS's public search, anchored to this eligible release
/// facility. Recovered rows expose only dates, source lineage and allowlisted
/// document URLs; report contents and source identifiers remain private.
pub async fn get_v2_aphis_report_links_handler(
    State(state): State<ApiState>,
    Path(facility_id): Path<uuid::Uuid>,
    Query(params): Query<AphisReportLinkParams>,
) -> impl IntoResponse {
    let kind = match params.kind.as_deref() {
        Some("annual_reports") => "annual_reports",
        Some("inspections") => "inspections",
        _ => return aphis_report_link_error(StatusCode::BAD_REQUEST, "invalid_report_kind", "report kind is unsupported"),
    };
    let profile = params.profile.as_deref().unwrap_or("official");
    if !["official", "secondary", "community"].contains(&profile) {
        return aphis_report_link_error(StatusCode::BAD_REQUEST, "invalid_profile", "profile is unsupported");
    }
    let limit = params.limit.unwrap_or(20);
    if !(1..=APHIS_PUBLIC_REPORT_PAGE_MAX).contains(&limit) {
        return aphis_report_link_error(StatusCode::BAD_REQUEST, "invalid_limit", "limit must be between 1 and 100");
    }
    let Some(pool) = state.database else {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "database_not_configured", "APHIS references unavailable");
    };
    let Ok(mut client) = pool.get().await else {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "database_pool_unavailable", "APHIS references unavailable");
    };
    let Ok(transaction) = client.build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true).start().await else {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_unavailable", "APHIS references unavailable");
    };
    // This bounded lookup expands release eligibility views. Avoid compiling
    // their full plan on each report request, as the other public APIs do.
    if transaction.batch_execute("SET LOCAL jit=off").await.is_err() {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "database_transaction_unavailable", "APHIS references unavailable");
    }
    let release = transaction.query_opt(
        "SELECT r.release_id,r.ruleset_version,history.provenance_source_id,stored.public_detail::text FROM uec.releases r JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 JOIN uec.public_discovery_api_read_model history ON history.release_id=r.release_id AND history.facility_id=$2 JOIN uec.public_discovery_read_model_rows stored ON stored.release_id=history.release_id AND stored.facility_id=history.facility_id AND stored.observation_id=history.observation_id LEFT JOIN uec.public_release_history old ON old.release_id=r.release_id AND old.profile=r.profile WHERE r.test_only IS NOT TRUE AND r.profile=$1 AND ($3::text IS NULL OR r.release_id=$3) AND (r.status='promoted' OR ($3::text IS NOT NULL AND old.release_id IS NOT NULL AND r.status='validated')) ORDER BY r.created_at DESC,r.release_id DESC LIMIT 1",
        &[&profile, &facility_id, &params.release_id],
    ).await;
    let release = match release {
        Ok(Some(release)) => release,
        Ok(None) => return aphis_report_link_error(StatusCode::NOT_FOUND, "aphis_report_unavailable", "APHIS report references unavailable"),
        Err(_) => return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_report_unavailable", "APHIS references are temporarily unavailable"),
    };
    let release_id: String = release.get(0);
    let ruleset: String = release.get(1);
    let source_id: String = release.get(2);
    if source_id != "us.aphis" {
        return aphis_report_link_error(StatusCode::NOT_FOUND, "aphis_report_unavailable", "APHIS report references unavailable");
    }
    let detail: Value = match serde_json::from_str(release.get::<_, String>(3).as_str()) {
        Ok(detail) => detail,
        Err(_) => return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_report_unavailable", "APHIS report references unavailable"),
    };
    let certificate = detail.get("establishment_id").and_then(Value::as_str)
        .and_then(|value| value.strip_prefix(APHIS_REGISTRATION_ESTABLISHMENT_PREFIX))
        .and_then(aphis_report_search_certificate);
    let Some(certificate) = certificate else {
        return aphis_report_link_error(StatusCode::NOT_FOUND, "aphis_report_unavailable", "APHIS report references unavailable");
    };
    let history_page = params.cursor.and_then(aphis_public_history_cursor_page);
    let approved_events = transaction.query(
        "SELECT event_date::text,event_period FROM uec.graph_public_evidence_references_current WHERE release_id=$1 AND public_entity_id=$2 AND endpoint_source_id='us.aphis' AND evidence_type=$3",
        &[&release_id, &facility_id, &kind],
    ).await;
    let Ok(approved_events) = approved_events else {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_report_unavailable", "APHIS report references unavailable");
    };
    let approved_event_keys: HashSet<String> = approved_events.into_iter().filter_map(|row| {
        let date: Option<String> = row.get(0);
        let period: Option<String> = row.get(1);
        date.or(period)
    }).collect();
    let mut refs = if history_page.is_none() {
        let cursor = params.cursor;
        match transaction.query(
            "SELECT evidence_ref_id,event_date::text,event_period FROM uec.graph_public_evidence_references_current WHERE release_id=$1 AND public_entity_id=$2 AND endpoint_source_id='us.aphis' AND evidence_type=$3 AND ($4::uuid IS NULL OR evidence_ref_id<$4) ORDER BY evidence_ref_id DESC LIMIT $5",
            &[&release_id, &facility_id, &kind, &cursor, &(limit + 1)],
        ).await {
            Ok(rows) => rows,
            Err(_) => return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_report_unavailable", "APHIS report references unavailable"),
        }
    } else { Vec::new() };
    let refs_more = refs.len() > limit as usize;
    if refs_more { refs.truncate(limit as usize); }
    let ref_next_cursor = refs_more.then(|| refs.last().map(|row| row.get::<_, uuid::Uuid>(0))).flatten();
    if transaction.commit().await.is_err() {
        return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_report_unavailable", "APHIS report references unavailable");
    }
    // Upstream report lookup can take seconds. Release the pool slot first.
    drop(client);
    let page_index = i64::from(history_page.unwrap_or(0));
    let lookup_limit = if history_page.is_none() && !refs.is_empty() { APHIS_PUBLIC_REPORT_PAGE_MAX } else { limit };
    let upstream = match aphis_public_report_links(&certificate, kind, page_index, lookup_limit).await {
        Ok(page) => page,
        Err(AphisPublicReportLinkError::Busy) => return aphis_report_link_error(StatusCode::SERVICE_UNAVAILABLE, "aphis_query_busy", "APHIS report links are busy; retry shortly"),
        Err(AphisPublicReportLinkError::Source) => return aphis_report_link_error(StatusCode::BAD_GATEWAY, "aphis_source_unavailable", "APHIS report links are temporarily unavailable"),
    };
    let has_approved_refs = !refs.is_empty();
    let mut data: Vec<Value> = refs.into_iter().map(|reference| {
        let reference_id: uuid::Uuid = reference.get(0);
        let event_date: Option<String> = reference.get(1);
        let event_period: Option<String> = reference.get(2);
        aphis_approved_public_report_link(reference_id, kind, event_date, event_period, &upstream.candidates)
    }).collect();
    if history_page.is_some() || !has_approved_refs {
        for candidate in &upstream.candidates {
            let row = &candidate.link;
            let key = if kind == "annual_reports" { row.get("event_period") } else { row.get("event_date") }
                .and_then(Value::as_str);
            if key.is_some_and(|key| approved_event_keys.contains(key)) { continue; }
            if let Some(recovered) = aphis_recovered_public_report_link(&candidate.link, kind, &release_id, facility_id) {
                data.push(recovered);
            }
        }
    }
    let history_available = upstream.has_more || upstream.candidates.iter().any(|candidate| {
        let row = &candidate.link;
        let key = if kind == "annual_reports" { row.get("event_period") } else { row.get("event_date") }
            .and_then(Value::as_str);
        !key.is_some_and(|key| approved_event_keys.contains(key))
            && (row.get("report_url").is_some_and(|value| !value.is_null())
                || row.get("column_e_url").is_some_and(|value| !value.is_null()))
    });
    let next_cursor = if refs_more {
        ref_next_cursor
    } else if history_page.is_none() && has_approved_refs && history_available {
        Some(aphis_public_history_cursor(0))
    } else if upstream.has_more {
        page_index.checked_add(1)
            .filter(|next_page| *next_page <= i64::from(APHIS_PUBLIC_HISTORY_MAX_PAGE))
            .and_then(|next_page| u32::try_from(next_page).ok())
            .map(aphis_public_history_cursor)
    } else { None };
    no_store_response(Json(json!({"api_version":"v2","data":data,"meta":{"release_id":release_id,"ruleset_version":ruleset,"profile":profile,"kind":kind,"limit":limit,"next_cursor":next_cursor,"public_projection":true}})).into_response())
}

#[cfg(test)]
mod aphis_public_report_link_tests {
    use super::*;

    #[test]
    fn annual_report_link_projection_keeps_only_approved_period_and_official_links() {
        let source = json!({
            "year":"2025", "reportLink":"https://aphis.my.site.com/PublicSearchTool/s/annual-report?id=opaque",
            "columnELink":"https://www.aphis.usda.gov/sites/default/files/report.pdf",
            "exceptionReport":true, "dogs":99, "Account Name":"private name", "Address":"private address"
        });
        let output = aphis_public_link_row(&source, "annual_reports").unwrap();
        assert_eq!(output, json!({
            "event_period":"2025", "report_url":"https://aphis.my.site.com/PublicSearchTool/s/annual-report?id=opaque",
            "column_e_url":"https://www.aphis.usda.gov/sites/default/files/report.pdf"
        }));
    }

    #[test]
    fn report_link_allowlist_rejects_non_aphis_hosts_and_open_redirects() {
        for url in [
            "http://aphis.my.site.com/PublicSearchTool/s/report",
            "https://aphis.my.site.com.evil.test/PublicSearchTool/s/report",
            "https://aphis.my.site.com/redirect/report",
            "https://aphis.my.site.com/PublicSearchTool/s/annual-reports",
            "https://aphis.my.site.com/PublicSearchTool/s/inspection-reports",
            "https://direct.aphis.usda.gov/awa/research-facility-report/annual-summary",
            "https://user@aphis.my.site.com/PublicSearchTool/s/report",
            "https://example.force.com/sfc/dist/version/download/?asPdf=true&d=token&ids=068000000000000AAA&oid=00D000000000000",
            "https://aphis.file.force.com/sfc/servlet.shepherd/version/download/068000000000000AAA",
            "https://aphis.file.force.com/sfc/dist/version/download/?asPdf=true&d=token&ids=068000000000000AAA&oid=00D000000000000&extra=x",
            "https://aphis.file.force.com/sfc/dist/version/download/?asPdf=true&d=token&ids=bad&oid=00D000000000000",
            "https://aphis.file.force.com/sfc/dist/version/download/?asPdf=true&d=https://evil.test&ids=068000000000000AAA&oid=00D000000000000",
        ] {
            assert_eq!(safe_aphis_report_document_url(Some(&json!(url))), None);
        }
    }

    #[test]
    fn report_link_allowlist_accepts_official_aphis_salesforce_documents_only_at_download_path() {
        let url = "https://aphis.file.force.com/sfc/dist/version/download/?oid=00D000000000000&ids=068000000000000AAA&d=token/with-safe~chars&asPdf=true";
        assert_eq!(safe_aphis_report_document_url(Some(&json!(url))), Some(url.into()));
    }

    #[test]
    fn inspection_report_projection_requires_a_real_date_and_drops_upstream_fields() {
        let source = json!({
            "inspectionDate":"2025-02-03", "reportLink":"https://direct.aphis.usda.gov/awa/reports/public.pdf",
            "numCritical":4, "accountName":"private name"
        });
        assert_eq!(aphis_public_link_row(&source, "inspections").unwrap(), json!({
            "event_date":"2025-02-03", "report_url":"https://direct.aphis.usda.gov/awa/reports/public.pdf",
            "column_e_url":null
        }));
        assert!(aphis_public_link_row(&json!({"inspectionDate":"not-a-date"}), "inspections").is_none());
    }

    #[test]
    fn source_result_only_matches_an_existing_release_year_or_date() {
        let rows = vec![
            AphisPublicReportCandidate { link: json!({"event_period":"2025","report_url":"https://aphis.my.site.com/PublicSearchTool/s/annual-report?id=r"}) },
            AphisPublicReportCandidate { link: json!({"event_date":"2025-02-03","report_url":"https://aphis.my.site.com/PublicSearchTool/s/inspection-report?id=i"}) },
        ];
        assert_eq!(aphis_public_link_for_approved_reference(&rows, "annual_reports", None, Some("2025")), Some(&rows[0].link));
        assert_eq!(aphis_public_link_for_approved_reference(&rows, "annual_reports", None, Some("2024")), None);
        assert_eq!(aphis_public_link_for_approved_reference(&rows, "inspections", Some("2025-02-03"), None), Some(&rows[1].link));
        assert_eq!(aphis_public_link_for_approved_reference(&rows, "inspections", Some("2025-02-04"), None), None);
    }

    #[test]
    fn report_search_certificate_shape_is_broader_than_annual_evidence_alias() {
        let registration = "12-T-3456";
        assert_eq!(aphis_registration_certificate_alias(registration), None);
        assert_eq!(aphis_report_search_certificate(registration), Some(registration.into()));
        assert_eq!(aphis_report_search_certificate("12-t-3456"), None);
        assert_eq!(aphis_report_search_certificate("12-T-34567"), None);
    }

    #[test]
    fn historical_recovery_is_exact_release_lineage_and_contains_only_actual_safe_documents() {
        let source = json!({
            "year":"2024", "reportLink":"https://aphis.my.site.com/PublicSearchTool/s/annual-report?id=opaque",
            "columnELink":"https://www.aphis.usda.gov/sites/default/files/column-e.pdf",
            "Account Name":"not returned", "Address":"not returned", "dogs":99
        });
        let facility = uuid::Uuid::parse_str("550e8400-e29b-41d4-a716-446655440000").unwrap();
        // Exercise the same raw -> sanitized candidate -> recovery path used
        // by the live handler, rather than passing a raw fixture directly.
        let candidate = AphisPublicReportCandidate {
            link: aphis_public_link_row(&source, "annual_reports").unwrap(),
        };
        let recovered = aphis_recovered_public_report_link(&candidate.link, "annual_reports", "release-2026-10-18", facility).unwrap();
        assert_eq!(recovered["event_period"], "2024");
        assert_eq!(recovered["reference_origin"], "source_history_recovery");
        assert_eq!(recovered["match_method"], "exact_release_source_identifier");
        assert!(recovered["reference_id"].as_str().is_some());
        assert!(recovered.get("Account Name").is_none());
        let no_document = AphisPublicReportCandidate {
            link: aphis_public_link_row(&json!({"year":"2024"}), "annual_reports").unwrap(),
        };
        assert!(aphis_recovered_public_report_link(&no_document.link, "annual_reports", "release-2026-10-18", facility).is_none());

        let inspection_source = json!({
            "inspectionDate":"2024-07-08",
            "reportLink":"https://aphis.my.site.com/PublicSearchTool/s/inspection-report?id=opaque",
            "Account Name":"not returned", "Address":"not returned"
        });
        let inspection_candidate = AphisPublicReportCandidate {
            link: aphis_public_link_row(&inspection_source, "inspections").unwrap(),
        };
        let recovered_inspection = aphis_recovered_public_report_link(&inspection_candidate.link, "inspections", "release-2026-10-18", facility).unwrap();
        assert_eq!(recovered_inspection["event_date"], "2024-07-08");
        assert_eq!(recovered_inspection["reference_origin"], "source_history_recovery");
        assert_eq!(aphis_public_history_cursor_page(aphis_public_history_cursor(100)), Some(100));
        assert_eq!(aphis_public_history_cursor(100).get_version_num(), 4);
        assert_eq!(aphis_public_history_cursor_page(uuid::Uuid::parse_str("550e8400-e29b-41d4-a716-446655440000").unwrap()), None);
    }

    #[test]
    fn report_search_message_carries_bounded_history_page_index() {
        let message = build_ar_message("12-R-3456", 40, 20);
        assert_eq!(message["actions"][0]["params"]["searchCriteria"]["index"], 40);
        assert_eq!(message["actions"][0]["params"]["searchCriteria"]["numberOfRows"], 20);
    }

    #[test]
    fn current_release_evidence_is_checked_before_resolver_cache_lookup() {
        let source = include_str!("lib.rs");
        let handler = source.split("pub async fn get_v2_aphis_report_links_handler").nth(1).unwrap();
        let bounded_plan = handler.find("SET LOCAL jit=off").unwrap();
        let release_lookup = handler.find("let release = transaction.query_opt").unwrap();
        assert!(bounded_plan < release_lookup);
        let live_gate = handler.find("graph_public_evidence_references_current").unwrap();
        let resolver_cache = handler.find("aphis_public_report_links(&certificate, kind").unwrap();
        assert!(live_gate < resolver_cache);
        assert!(handler.contains("provenance_source_id"));
        assert!(handler.contains("exact_release_source_identifier"));
        assert!(handler.contains("aphis_approved_public_report_link"));
        assert!(source.contains("reference_origin\":\"release_approved_evidence\""));
        assert!(!handler.contains("Query<AphisQueryParams>"));
    }

    #[test]
    fn report_link_endpoint_responses_are_no_store_even_on_errors() {
        let response = aphis_report_link_error(StatusCode::BAD_GATEWAY, "source", "unavailable");
        assert_eq!(response.headers()[axum::http::header::CACHE_CONTROL], "no-store");
    }
}

#[derive(Deserialize)]
pub struct AphisQueryParams {
    cert: String,
    #[serde(rename = "type")]
    query_type: String,
}

pub async fn get_aphis_query_handler(Query(params): Query<AphisQueryParams>) -> impl IntoResponse {
    let is_annual = params.query_type == "annual";
    let action_name = if is_annual {
        "doARSearch"
    } else {
        "doIRSearch_UI"
    };
    let page_uri = if is_annual {
        "/PublicSearchTool/s/annual-reports"
    } else {
        "/PublicSearchTool/s/inspection-reports"
    };
    let message = if is_annual {
        build_ar_message(&params.cert, 0, APHIS_PUBLIC_REPORT_PAGE_MAX)
    } else {
        build_ir_message(&params.cert, 0, APHIS_PUBLIC_REPORT_PAGE_MAX)
    };

    let (fwuid, loaded) = match get_or_refresh_aphis_context(false).await {
        Ok(ctx) => ctx,
        Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
    };

    let body = match call_aphis_api(&fwuid, &loaded, message.clone(), action_name, page_uri).await {
        Ok(b) => b,
        Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
    };

    let state = body["actions"][0]["state"].as_str().unwrap_or("ERROR");
    let body = if state != "SUCCESS" {
        let (fwuid2, loaded2) = match get_or_refresh_aphis_context(true).await {
            Ok(ctx) => ctx,
            Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
        };
        match call_aphis_api(&fwuid2, &loaded2, message, action_name, page_uri).await {
            Ok(b) => b,
            Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
        }
    } else {
        body
    };

    let results = body["actions"][0]["returnValue"]["results"].clone();
    let results = if results.is_array() {
        results
    } else {
        Value::Array(vec![])
    };
    Json(results).into_response()
}
