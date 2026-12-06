//! Administrative reference groups, kept separate from facility coordinates.
use crate::{ApiState, v2_error};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    io::Read,
    path::PathBuf,
};
use uuid::Uuid;

const SCHEMA: &str = "uec-municipality-reference-artifact-v1";
const SOURCE: &str = "br.sif.registered";
const MAX_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Member {
    id: Uuid,
    source_record_id: Uuid,
    public_city: String,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Municipality {
    code: String,
    name: String,
    uf: String,
    point: [f64; 2],
    boundary: Value,
    members: Vec<Member>,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Artifact {
    schema_version: String,
    release_id: String,
    source_id: String,
    attribution: String,
    provenance: Vec<Value>,
    municipalities: Vec<Municipality>,
}

fn valid_position(point: &[f64; 2]) -> bool {
    point.iter().all(|n| n.is_finite())
        && (-74.0..=-28.0).contains(&point[0])
        && (-34.0..=6.0).contains(&point[1])
}
fn valid_boundary(value: &Value) -> bool {
    if value.as_object().is_none_or(|o| o.len() != 2) {
        return false;
    }
    let polygon = |p: &Value| {
        p.as_array().is_some_and(|rings| {
            !rings.is_empty()
                && rings.len() <= 500
                && rings.iter().all(|r| {
                    r.as_array().is_some_and(|points| {
                        points.len() >= 4
                            && points.len() <= 100_000
                            && points.first() == points.last()
                            && points.iter().all(|point| {
                                point.as_array().is_some_and(|pair| {
                                    pair.len() == 2
                                        && pair[0]
                                            .as_f64()
                                            .zip(pair[1].as_f64())
                                            .is_some_and(|(x, y)| valid_position(&[x, y]))
                                })
                            })
                    })
                })
        })
    };
    match value["type"].as_str() {
        Some("Polygon") => polygon(&value["coordinates"]),
        Some("MultiPolygon") => value["coordinates"]
            .as_array()
            .is_some_and(|p| !p.is_empty() && p.len() <= 500 && p.iter().all(polygon)),
        _ => false,
    }
}
fn validate(artifact: &Artifact, release: &str) -> bool {
    let mut codes = HashSet::new();
    let mut members = HashSet::new();
    artifact.schema_version == SCHEMA
        && artifact.release_id == release
        && artifact.source_id == SOURCE
        && !artifact.attribution.is_empty()
        && artifact.attribution.len() <= 500
        && artifact.provenance.len() <= 64
        && artifact.municipalities.len() <= 6000
        && artifact.municipalities.iter().all(|m| {
            m.code.len() == 7
                && m.code.bytes().all(|c| c.is_ascii_digit())
                && codes.insert(&m.code)
                && !m.name.is_empty()
                && m.name.len() <= 200
                && m.uf.len() == 2
                && m.uf.bytes().all(|c| c.is_ascii_uppercase())
                && valid_position(&m.point)
                && valid_boundary(&m.boundary)
                && !m.members.is_empty()
                && m.members.iter().all(|member| {
                    !member.public_city.trim().is_empty()
                        && member.public_city.len() <= 500
                        && members.insert(member.id)
                })
        })
        && members.len() <= 5000
}

fn load(release: &str) -> Result<Option<(Artifact, String)>, ()> {
    let Some(root) = std::env::var_os("UEC_MUNICIPALITY_REFERENCE_DIR") else {
        return Ok(None);
    };
    let root = PathBuf::from(root).canonicalize().map_err(|_| ())?;
    let path = root.join(format!("{release}.json"));
    if !path.exists() {
        return Ok(None);
    }
    let path = path.canonicalize().map_err(|_| ())?;
    if !path.starts_with(&root) || std::fs::metadata(&path).map_err(|_| ())?.len() > MAX_BYTES {
        return Err(());
    }
    let mut raw = Vec::new();
    std::fs::File::open(path)
        .map_err(|_| ())?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut raw)
        .map_err(|_| ())?;
    if raw.len() as u64 > MAX_BYTES {
        return Err(());
    }
    parse_bytes(release, &raw).map(Some)
}

fn parse_bytes(release: &str, raw: &[u8]) -> Result<(Artifact, String), ()> {
    if raw.is_empty() || raw.len() as u64 > MAX_BYTES {
        return Err(());
    }
    let artifact: Artifact = serde_json::from_slice(raw).map_err(|_| ())?;
    if !validate(&artifact, release) {
        return Err(());
    }
    Ok((artifact, format!("{:x}", Sha256::digest(raw))))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Params {
    release_id: String,
    profile: Option<String>,
    q: Option<String>,
    country_code: Option<String>,
    source_id: Option<String>,
    category_keys: Option<String>,
    display_precision: Option<String>,
    facility_id: Option<Uuid>,
}

fn published_component(manifest: &Value, release: &str, digest: &str) -> bool {
    let c = &manifest["municipality_reference_artifact"];
    c["schema_version"] == "uec-municipality-reference-manifest-v1"
        && c["release_id"] == release
        && c["profile"] == "official"
        && c["source_id"] == SOURCE
        && c["artifact_sha256"] == digest
        && c["review"]["publication_eligible"] == true
        && c["review"]["privacy"] == "passed"
        && c["review"]["rights"] == "cleared"
        && c["review"]["geometry"] == "approved"
        && c["review"]["actor"]
            .as_str()
            .is_some_and(|value| !value.trim().is_empty() && value.len() <= 160)
        && ["method_references", "evidence_references"]
            .iter()
            .all(|key| {
                c["review"][key].as_array().is_some_and(|refs| {
                    !refs.is_empty()
                        && refs.len() <= 20
                        && refs.iter().all(|value| {
                            value
                                .as_str()
                                .is_some_and(|s| !s.is_empty() && s.len() <= 500)
                        })
                })
            })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublicMember {
    id: Uuid,
    category_keys: Vec<String>,
}

fn visible_members(
    municipality: &Municipality,
    eligible: &HashMap<(Uuid, Uuid, String), Vec<String>>,
    categories: &[String],
) -> Vec<PublicMember> {
    municipality
        .members
        .iter()
        .filter_map(|member| {
            let keys = eligible.get(&(
                member.id,
                member.source_record_id,
                member.public_city.clone(),
            ))?;
            if !categories.is_empty() && !keys.iter().any(|key| categories.contains(key)) {
                return None;
            }
            Some(PublicMember {
                id: member.id,
                category_keys: if keys.is_empty() {
                    vec!["unclassified".into()]
                } else {
                    keys.clone()
                },
            })
        })
        .collect()
}

pub async fn get(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(params): Query<Params>,
) -> axum::response::Response {
    let fail = || {
        v2_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "municipality_references_unavailable",
            "Municipality references unavailable.",
        )
    };
    if params.release_id.is_empty()
        || params.release_id.len() > 160
        || !params
            .release_id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        || params.profile.as_deref().is_some_and(|p| p != "official")
        || params
            .q
            .as_deref()
            .is_some_and(|q| q.len() > 120 || !crate::usable_public_search(q))
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "Municipality reference filter is invalid.",
        );
    }
    let category_keys: Vec<String> = params
        .category_keys
        .as_deref()
        .map(|value| value.split(',').map(str::to_owned).collect())
        .unwrap_or_default();
    if category_keys.len() > 6
        || category_keys
            .iter()
            .any(|k| !crate::V2_TAXONOMY_PRIMARY_CATEGORIES.contains(&k.as_str()))
        || params.country_code.as_deref().is_some_and(|s| {
            s.split(',').count() > 32
                || s.split(',')
                    .any(|v| v.len() != 2 || !v.bytes().all(|c| c.is_ascii_uppercase()))
        })
        || params.source_id.as_deref().is_some_and(|s| {
            s.split(',').count() > 32
                || s.split(',').any(|v| {
                    v.is_empty()
                        || v.len() > 160
                        || !v
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
                })
        })
        || params.display_precision.as_deref().is_some_and(|s| {
            s.split(',').any(|v| {
                ![
                    "exact",
                    "source_reported",
                    "city",
                    "coarse",
                    "approximate",
                    "unmapped",
                ]
                .contains(&v)
            })
        })
    {
        return v2_error(
            StatusCode::BAD_REQUEST,
            "invalid_filter",
            "Municipality reference filter is invalid.",
        );
    }
    let candidate = headers.contains_key(crate::DEV_PREVIEW_TOKEN_HEADER);
    if candidate {
        if let Err(response) = crate::real_preview_authorized(&state, &headers) {
            return response;
        }
    }
    let Some(pool) = state.database.as_ref() else {
        return fail();
    };
    let Ok(mut client) = pool.get().await else {
        return fail();
    };
    let Ok(tx) = client
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await
    else {
        return fail();
    };
    if tx
        .batch_execute("SET LOCAL jit=off; SET LOCAL statement_timeout='15s'")
        .await
        .is_err()
    {
        return fail();
    }
    let release=tx.query_opt("SELECT manifest.manifest::text,manifest.manifest_sha256,COALESCE(r.summary->>'candidate_only'='true',false),g.generation FROM uec.releases r JOIN uec.public_discovery_read_models model USING(release_id) JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 LEFT JOIN uec.public_release_history h ON h.release_id=r.release_id AND h.profile=r.profile CROSS JOIN uec.public_suppression_generation g WHERE r.release_id=$1 AND r.profile='official' AND (r.status='promoted' OR (r.status='validated' AND h.release_id IS NOT NULL)) AND r.test_only IS NOT TRUE",&[&params.release_id]).await;
    let release = match release {
        Ok(Some(r)) => r,
        Ok(None) => {
            return v2_error(
                StatusCode::GONE,
                "release_unavailable",
                "Displayed release is unavailable.",
            );
        }
        Err(_) => return fail(),
    };
    let manifest_text: String = release.get(0);
    let Ok(manifest) = serde_json::from_str::<Value>(&manifest_text) else {
        return fail();
    };
    let digest: String = release.get(1);
    let generation: i64 = release.get(3);
    if format!(
        "{:x}",
        Sha256::digest(crate::canonical_json(&manifest).as_bytes())
    ) != digest
    {
        return fail();
    }
    // Older deployments remain readable before migration. Once the view exists,
    // an explicit latest withdrawal takes precedence over a file component.
    let has_components = match tx
        .query_one(
            "SELECT to_regclass('uec.public_municipality_reference_components') IS NOT NULL",
            &[],
        )
        .await
    {
        Ok(row) => row.get::<_, bool>(0),
        Err(_) => return fail(),
    };
    let supplement = if has_components {
        match tx.query_opt("SELECT decision,artifact_sha256,descriptor::text,payload FROM uec.public_municipality_reference_components WHERE release_id=$1 AND base_manifest_sha256=$2", &[&params.release_id,&digest]).await {
            Ok(value) => value, Err(_) => return fail(),
        }
    } else {
        None
    };
    let withdrawn = supplement
        .as_ref()
        .is_some_and(|row| row.get::<_, String>(0) == "withdraw");
    let mut component_manifest = manifest.clone();
    let loaded = if let Some(row) = supplement.as_ref().filter(|_| !withdrawn) {
        let raw: Vec<u8> = row.get(3);
        let descriptor: Value = match serde_json::from_str(&row.get::<_, String>(2)) {
            Ok(value) => value,
            Err(_) => return fail(),
        };
        if descriptor["prepared_against_manifest_sha256"] != digest
            || descriptor["prepared_source_release_id"] != params.release_id
        {
            return fail();
        }
        component_manifest["municipality_reference_artifact"] = descriptor;
        match parse_bytes(&params.release_id, &raw) {
            Ok((artifact, sha)) if sha == row.get::<_, String>(1) => Some((artifact, sha)),
            _ => return fail(),
        }
    } else if withdrawn {
        None
    } else if candidate || manifest.get("municipality_reference_artifact").is_some() {
        match load(&params.release_id) {
            Ok(a) => a,
            Err(_) => return fail(),
        }
    } else {
        None
    };
    let mut output = Vec::new();
    let mut artifact_digest = None;
    let mut attribution = String::new();
    if let Some((mut artifact, sha)) = loaded {
        let published = published_component(&component_manifest, &params.release_id, &sha);
        if published || candidate {
            artifact_digest = Some(sha);
            attribution = artifact.attribution.clone();
            if let Some(id) = params.facility_id {
                artifact
                    .municipalities
                    .retain(|m| m.members.iter().any(|member| member.id == id));
            }
            let applies = params
                .country_code
                .as_deref()
                .is_none_or(|s| s.split(',').any(|c| c == "BR"))
                && params
                    .source_id
                    .as_deref()
                    .is_none_or(|s| s.split(',').any(|c| c == SOURCE))
                && params.display_precision.as_deref().is_none_or(|s| {
                    s.split(',')
                        .any(|p| ["city", "coarse", "approximate"].contains(&p))
                });
            if applies {
                let _permit = match tokio::time::timeout(
                    std::time::Duration::from_secs(2),
                    crate::PUBLIC_DISCOVERY_LIMITER.acquire(),
                )
                .await
                {
                    Ok(Ok(permit)) => permit,
                    _ => return fail(),
                };
                let ids: Vec<Uuid> = artifact
                    .municipalities
                    .iter()
                    .flat_map(|m| m.members.iter().map(|r| r.id))
                    .collect();
                let view = if release.get::<_, bool>(2) {
                    "uec.public_discovery_api_candidate_read_model"
                } else {
                    "uec.public_discovery_api_read_model"
                };
                let q = params.q.as_deref().map(|v| {
                    v.trim()
                        .replace('\\', "\\\\")
                        .replace('%', "\\%")
                        .replace('_', "\\_")
                });
                let country: Option<String> = Some("BR".into());
                let cte = if q.is_some() {
                    format!("{},", crate::v2_public_search_matches_cte("$3"))
                } else {
                    String::new()
                };
                let search = if q.is_some() {
                    "AND EXISTS(SELECT 1 FROM search_matches s WHERE s.facility_id=p.facility_id AND s.observation_id=p.observation_id)"
                } else {
                    "AND $3::text IS NULL"
                };
                let query = format!(
                    r#"WITH {cte} live AS MATERIALIZED (
                    SELECT facility_id,source_record_id,observation_id,city,country_code,provenance_source_id,
                      (display_location IS NOT NULL AND display_precision<>'unmapped') AS mapped
                    FROM {view} WHERE release_id=$1 AND facility_id=ANY($4::uuid[])
                ), eligible AS MATERIALIZED (
                    SELECT p.facility_id,p.source_record_id,p.observation_id,p.city
                    FROM live p WHERE
                      p.country_code=ANY(string_to_array($2,','))
                      AND p.provenance_source_id='br.sif.registered'
                      AND p.city IS NOT NULL AND NOT p.mapped
                      AND NOT EXISTS(SELECT 1 FROM live mapped
                        WHERE mapped.facility_id=p.facility_id AND mapped.mapped) {search}
                ) SELECT e.facility_id,e.source_record_id,e.city,
                    ARRAY(SELECT DISTINCT a.primary_key
                        FROM uec.observation_taxonomy_assignment_sets s
                        JOIN uec.observation_taxonomy_assignments a USING(assignment_set_id)
                        WHERE s.observation_id=e.observation_id AND s.taxonomy_version='uec-taxonomy-v1'
                          AND NOT EXISTS(SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
                            WHERE newer.observation_id=s.observation_id AND newer.taxonomy_version=s.taxonomy_version
                              AND (newer.created_at,newer.assignment_set_id)>(s.created_at,s.assignment_set_id))
                        ORDER BY a.primary_key) FROM eligible e"#
                );
                let rows = match tx
                    .query(&query, &[&params.release_id, &country, &q, &ids])
                    .await
                {
                    Ok(rows) => rows,
                    Err(_) => return fail(),
                };
                let mut eligible: HashMap<(Uuid, Uuid, String), Vec<String>> = HashMap::new();
                for row in rows {
                    eligible
                        .entry((row.get(0), row.get(1), row.get(2)))
                        .or_default()
                        .extend(row.get::<_, Vec<String>>(3));
                }
                for keys in eligible.values_mut() {
                    keys.sort();
                    keys.dedup();
                }
                for m in artifact.municipalities {
                    let members = visible_members(&m, &eligible, &category_keys);
                    if !members.is_empty()
                        && params
                            .facility_id
                            .is_none_or(|id| members.iter().any(|member| member.id == id))
                    {
                        output.push(json!({"code":m.code,"name":m.name,"uf":m.uf,"point":m.point,"boundary":m.boundary,"members":members}));
                    }
                }
            }
        } else if component_manifest
            .get("municipality_reference_artifact")
            .is_some()
        {
            return fail();
        }
    } else if !withdrawn
        && component_manifest
            .get("municipality_reference_artifact")
            .is_some()
    {
        return fail();
    }
    if tx.commit().await.is_err() {
        return fail();
    }
    ([(axum::http::header::CACHE_CONTROL,"no-store")],Json(json!({"api_version":"v2","data":{
        "schemaVersion":"uec-municipality-references-v1","releaseId":params.release_id,"manifestSha256":digest,
        "suppressionGeneration":generation,"artifactSha256":artifact_digest,"candidate":candidate,
        "attribution":attribution,"municipalities":output}}))).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn malformed_reference_geometry_and_unapproved_components_are_rejected() {
        assert!(!valid_boundary(
            &json!({"type":"Polygon","coordinates":[[[-46.,-23.],[-45.,-23.],[-45.,-22.],[-46.,-22.]]]})
        ));
        assert!(valid_boundary(
            &json!({"type":"Polygon","coordinates":[[[-46.,-23.],[-45.,-23.],[-45.,-22.],[-46.,-23.]]]})
        ));
        assert!(!published_component(&json!({}), "fixture", &"a".repeat(64)));
    }
    #[test]
    fn withdrawn_members_or_changed_public_localities_cannot_reappear() {
        let municipality: Municipality = serde_json::from_value(json!({"code":"9999999","name":"Fixture","uf":"SP","point":[-46,-23],
            "boundary":{"type":"Polygon","coordinates":[[[-47,-24],[-45,-24],[-45,-22],[-47,-24]]]},
            "members":[{"id":"00000000-0000-4000-8000-000000000001","sourceRecordId":"00000000-0000-4000-8000-000000000002","publicCity":"Fixture"}]})).unwrap();
        let member = &municipality.members[0];
        let mut eligible = HashMap::new();
        assert!(visible_members(&municipality, &eligible, &[]).is_empty());
        eligible.insert(
            (
                member.id,
                member.source_record_id,
                "Other public locality".into(),
            ),
            vec!["unclassified".into()],
        );
        assert!(visible_members(&municipality, &eligible, &[]).is_empty());
        eligible.insert(
            (
                member.id,
                member.source_record_id,
                member.public_city.clone(),
            ),
            vec!["unclassified".into()],
        );
        assert_eq!(visible_members(&municipality, &eligible, &[]).len(), 1);
        assert!(visible_members(&municipality, &eligible, &["slaughter".into()]).is_empty());
    }
}
