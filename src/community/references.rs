//! Public anchors always come from the serving pool, never the intake store.
use super::*;
use std::collections::{HashMap, HashSet};

pub(super) struct Reference {
    pub facility: Uuid,
    pub source: Uuid,
    pub release: String,
    pub name: Option<String>,
    pub country: Option<String>,
    pub locality: Option<String>,
}
pub(super) type References = HashMap<(Uuid, Uuid), Reference>;

fn reference(row: &tokio_postgres::Row) -> Reference {
    Reference { facility: row.get(0), source: row.get(1), release: row.get(2),
        name: row.get(3), country: row.get(4), locality: row.get(5) }
}
const FIELDS: &str = "p.facility_id,p.source_record_id,p.release_id,p.canonical_name,p.country_code,p.city";

pub(super) async fn lookup(api: &ApiState, facility: Uuid, source: Option<Uuid>, release: Option<&str>) -> Result<Option<Reference>, ()> {
    let client = api.database.as_ref().ok_or(())?.get().await.map_err(|_| ())?;
    let release = release.map(str::to_owned);
    let sql = format!("SELECT {FIELDS} FROM uec.map_facilities_public_discovery_read_model p JOIN uec.releases r USING(release_id) WHERE p.facility_id=$1 AND ($2::uuid IS NULL OR p.source_record_id=$2) AND ($3::text IS NULL OR p.release_id=$3) AND r.profile='official' ORDER BY r.created_at DESC,p.release_id DESC LIMIT 1");
    client.query_opt(&sql, &[&facility,&source,&release]).await.map(|row| row.as_ref().map(reference)).map_err(|_| ())
}

pub(super) async fn available(api: &ApiState, facility: Option<Uuid>, source: Option<Uuid>) -> Result<bool, ()> {
    match (facility, source) {
        (None, None) => Ok(true),
        (Some(facility), Some(source)) => Ok(lookup(api, facility, Some(source), None).await?.is_some()),
        _ => Ok(false),
    }
}

pub(super) async fn batch(api: &ApiState, anchors: &[(Uuid, Uuid)], release: Option<&str>) -> Result<References, ()> {
    if anchors.is_empty() { return Ok(HashMap::new()); }
    // Callers supply one bounded private page, never the entire contribution corpus.
    if anchors.len() > 200 { return Err(()); }
    let wanted: HashSet<_> = anchors.iter().copied().collect();
    let facilities: Vec<_> = anchors.iter().map(|(facility,_)| *facility).collect::<HashSet<_>>().into_iter().collect();
    let client = api.database.as_ref().ok_or(())?.get().await.map_err(|_| ())?;
    let release = release.map(str::to_owned);
    let sql = format!("SELECT DISTINCT ON(p.facility_id,p.source_record_id) {FIELDS} FROM uec.map_facilities_public_discovery_read_model p JOIN uec.releases r USING(release_id) WHERE p.facility_id=ANY($1::uuid[]) AND ($2::text IS NULL OR p.release_id=$2) AND r.profile='official' ORDER BY p.facility_id,p.source_record_id,r.created_at DESC,p.release_id DESC");
    let rows = client.query(&sql, &[&facilities,&release]).await.map_err(|_| ())?;
    Ok(rows.iter().map(reference).filter(|r| wanted.contains(&(r.facility,r.source))).map(|r| ((r.facility,r.source),r)).collect())
}
