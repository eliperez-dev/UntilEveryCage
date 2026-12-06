//! Reviewed public versions are independent of private intake and dataset releases.
//! No public write/reply endpoint: a future reply must pass this same review boundary.
use super::*;

pub(super) fn routes() -> Router<ApiState> {
    Router::new()
        .route("/api/community/contributions", get(list))
        .route(
            "/api/community/contributions/{contribution_id}",
            get(detail),
        )
        .route(
            "/api/private/community/submissions/{submission_id}/publish",
            post(publish).layer(DefaultBodyLimit::max(32 * 1024)),
        )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PublicationInput {
    title: String,
    body: String,
    source_urls: Vec<String>,
    observed_on: Option<String>,
    review_outcome: String,
    review_summary: String,
    target_release_id: Option<String>,
}

fn validate_publication(input: &PublicationInput) -> Result<(), &'static str> {
    for (text, max) in [
        (&input.title, 160),
        (&input.body, 8000),
        (&input.review_summary, 2000),
    ] {
        if text.trim().is_empty() || text.len() > max || text.contains('\0') {
            return Err(
                "a title, public explanation and scoped review summary are required within their limits",
            );
        }
    }
    if input.source_urls.len() > 8 || input.source_urls.iter().any(|s| !valid_url(s)) {
        return Err("supply at most eight complete source links without embedded credentials");
    }
    if !["corroborated", "inconclusive", "disputed"].contains(&input.review_outcome.as_str()) {
        return Err("record a supported factual review outcome");
    }
    if input
        .observed_on
        .as_ref()
        .is_some_and(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").is_err())
    {
        return Err("observation date is invalid");
    }
    if input.target_release_id.as_ref().is_some_and(|s| {
        s.is_empty()
            || s.len() > 160
            || !s
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    }) {
        return Err("target release is invalid");
    }
    Ok(())
}

async fn publish(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<PublicationInput>, JsonRejection>,
) -> Response {
    if !cs.config.enabled || !operator_ok(&cs.config, &headers) {
        return disabled();
    }
    let (Ok(Path(id)), Ok(Json(input))) = (path, body) else {
        return bad("publication request is invalid");
    };
    if let Err(message) = validate_publication(&input) {
        return bad(message);
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    let Ok(Some(row)) = tx.query_opt("SELECT kind,status,claim::text FROM uec.community_submissions WHERE submission_id=$1 FOR UPDATE", &[&id]).await else { return receipt_not_found(); };
    let claim: Value = serde_json::from_str(row.get::<_, &str>(2)).unwrap_or(Value::Null);
    if row.get::<_, &str>(0) != "evidence"
        || row.get::<_, &str>(1) != "screened"
        || claim["publication_consent"] != true
    {
        return bad(
            "only privacy-screened evidence with explicit publication permission may be published",
        );
    }
    let Some(target) = claim["target_record_id"]
        .as_str()
        .and_then(|s| Uuid::parse_str(s).ok())
    else {
        return bad("submission must identify an existing public facility");
    };
    // Resolve a source anchor using the same suppression-aware projection as facility detail.
    // A publication never creates a facility, source record, map pin or release membership.
    let target_row = tx.query_opt(
        "SELECT p.source_record_id,p.release_id FROM uec.map_facilities_public_discovery_read_model p JOIN uec.releases r USING(release_id) WHERE p.facility_id=$1 AND r.profile='official' AND ($2::text IS NULL OR p.release_id=$2) ORDER BY r.created_at DESC,p.release_id DESC LIMIT 1",
        &[&target,&input.target_release_id]).await;
    let Ok(Some(target_row)) = target_row else {
        return bad("target facility is unavailable in an eligible public release");
    };
    let source: Uuid = target_row.get(0);
    let release: String = target_row.get(1);
    let existing = tx.query_opt("SELECT contribution_id,current_version,target_source_record_id,state FROM uec.community_contributions WHERE submission_id=$1", &[&id]).await;
    let Ok(existing) = existing else {
        return unavailable();
    };
    let (contribution, version) = if let Some(existing) = existing {
        if existing.get::<_, &str>(3) == "withdrawn" || existing.get::<_, Uuid>(2) != source {
            return bad(
                "withdrawn contributions or changed source associations require a new submission",
            );
        }
        (existing.get::<_, Uuid>(0), existing.get::<_, i32>(1) + 1)
    } else {
        (Uuid::new_v4(), 1)
    };
    let sources = match serde_json::to_string(&input.source_urls) {
        Ok(v) => v,
        Err(_) => return unavailable(),
    };
    if tx.execute("INSERT INTO uec.community_contributions(contribution_id,submission_id,target_facility_id,target_source_record_id,target_release_id,state,current_version) VALUES($1,$2,$3,$4,$5,'published',$6) ON CONFLICT(submission_id) DO UPDATE SET current_version=$6,target_release_id=$5,state='published'",
        &[&contribution,&id,&target,&source,&release,&version]).await.is_err() { return unavailable(); }
    let observed = input
        .observed_on
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
    if tx.execute("INSERT INTO uec.community_contribution_versions(contribution_id,version,title,body,source_urls,observed_on,review_outcome,review_summary) VALUES($1,$2,$3,$4,$5::text::jsonb,$6,$7,$8)",
        &[&contribution,&version,&input.title.trim(),&input.body.trim(),&sources,&observed,&input.review_outcome,&input.review_summary.trim()]).await.is_err() { return unavailable(); }
    if tx.execute("UPDATE uec.community_submissions SET status='published',updated_at=now() WHERE submission_id=$1", &[&id]).await.is_err()
        || tx.execute("INSERT INTO uec.community_submission_events(submission_id,action,reason_code,actor_role) VALUES($1,'publish_contribution','eligible','operator')", &[&id]).await.is_err() { return unavailable(); }
    if cs.config.email.is_some() {
        if let Some(message) = email::status_message("published") {
            if email::enqueue(&tx, Uuid::new_v4(), id, "status_update", Some(message))
                .await
                .is_err()
            {
                return unavailable();
            }
        }
    }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    if let Some(config) = &cs.config.email {
        config.wake_worker();
    }
    Json(json!({"contribution_id": contribution, "version": version, "public_url": format!("#/community/contributions/{contribution}")})).into_response()
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct BrowseQuery {
    facility_id: Option<Uuid>,
    release_id: Option<String>,
    country: Option<String>,
    limit: Option<i64>,
    // The opaque cursor carries only a public timestamp and contribution ID.
    before: Option<String>,
}

// Only these deliberately approved version fields cross the public boundary.
// Both feed and detail recheck current source restrictions, including historical views.
const PUBLIC_FROM: &str = "FROM uec.community_contributions c
 JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id AND v.version=c.current_version
 JOIN uec.community_submissions s ON s.submission_id=c.submission_id AND s.status='published'
 JOIN LATERAL (SELECT p.facility_id,p.canonical_name,p.country_code,p.city,p.release_id
   FROM uec.map_facilities_public_discovery_read_model p JOIN uec.releases r USING(release_id)
   WHERE p.facility_id=c.target_facility_id AND p.source_record_id=c.target_source_record_id
     AND r.profile='official' AND ($2::text IS NULL OR p.release_id=$2)
   ORDER BY r.created_at DESC,p.release_id DESC LIMIT 1) f ON true
 WHERE c.state='published'";
const PUBLIC_FIELDS: &str = "c.contribution_id,c.current_version,c.published_at,v.title,v.body,v.source_urls::text,v.observed_on,v.review_outcome,v.review_summary,v.reviewer_role,v.reviewed_at,f.facility_id,f.canonical_name,f.country_code,f.city,f.release_id";

fn public_row(row: &tokio_postgres::Row) -> Value {
    let sources: String = row.get(5);
    json!({
        "contribution_id": row.get::<_, Uuid>(0), "version": row.get::<_, i32>(1),
        "published_at": row.get::<_, chrono::DateTime<Utc>>(2),
        "title": row.get::<_, String>(3), "body": row.get::<_, String>(4),
        "source_urls": serde_json::from_str::<Value>(&sources).unwrap_or(json!([])),
        "observed_on": row.get::<_, Option<NaiveDate>>(6), "review_outcome": row.get::<_, String>(7),
        "review_summary": row.get::<_, String>(8), "reviewer_role": row.get::<_, String>(9),
        "reviewed_at": row.get::<_, chrono::DateTime<Utc>>(10),
        "facility_id": row.get::<_, Uuid>(11), "facility_name": row.get::<_, Option<String>>(12),
        "country_code": row.get::<_, Option<String>>(13), "locality": row.get::<_, Option<String>>(14),
        "release_id": row.get::<_, String>(15), "origin": "community-submitted",
        "publication_status": "moderator-approved", "factual_review_status": "project-reviewed",
        "dataset_approval": "separate"
    })
}

async fn list(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    query: Result<Query<BrowseQuery>, QueryRejection>,
) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    }
    let Ok(Query(q)) = query else {
        return bad("browse parameters are invalid");
    };
    let limit = q.limit.unwrap_or(20);
    if !(1..=50).contains(&limit)
        || q.country
            .as_ref()
            .is_some_and(|s| s.len() != 2 || !s.bytes().all(|b| b.is_ascii_uppercase()))
        || q.release_id.as_ref().is_some_and(|s| {
            s.is_empty()
                || s.len() > 160
                || !s
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
    {
        return bad("browse parameters are invalid");
    }
    let cursor = match q.before.as_deref() {
        None => None,
        Some(s) => {
            let parsed = s.split_once('|').and_then(|(time, id)| {
                Some((
                    chrono::DateTime::parse_from_rfc3339(time)
                        .ok()?
                        .with_timezone(&Utc),
                    Uuid::parse_str(id).ok()?,
                ))
            });
            if parsed.is_none() {
                return bad("browse cursor is invalid");
            }
            parsed
        }
    };
    let timestamp = cursor.map(|c| c.0);
    let cursor_id = cursor.map(|c| c.1);
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let sql = format!(
        "SELECT {PUBLIC_FIELDS} {PUBLIC_FROM} AND ($1::uuid IS NULL OR c.target_facility_id=$1) AND ($3::text IS NULL OR f.country_code=$3) AND ($4::timestamptz IS NULL OR (c.published_at,c.contribution_id)<($4,$5::uuid)) ORDER BY c.published_at DESC,c.contribution_id DESC LIMIT $6"
    );
    let Ok(rows) = client
        .query(
            &sql,
            &[
                &q.facility_id,
                &q.release_id,
                &q.country,
                &timestamp,
                &cursor_id,
                &(limit + 1),
            ],
        )
        .await
    else {
        return unavailable();
    };
    let more = rows.len() > limit as usize;
    let items: Vec<Value> = rows.iter().take(limit as usize).map(public_row).collect();
    let next = if more {
        rows.get(limit as usize - 1).map(|r| {
            format!(
                "{}|{}",
                r.get::<_, chrono::DateTime<Utc>>(2).to_rfc3339(),
                r.get::<_, Uuid>(0)
            )
        })
    } else {
        None
    };
    Json(json!({"contributions":items,"next_cursor":next})).into_response()
}

async fn detail(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    }
    let Ok(Path(id)) = path else {
        return bad("contribution ID is invalid");
    };
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let release: Option<String> = None;
    let sql = format!("SELECT {PUBLIC_FIELDS} {PUBLIC_FROM} AND c.contribution_id=$1");
    match client.query_opt(&sql, &[&id, &release]).await {
        Ok(Some(row)) => Json(public_row(&row)).into_response(),
        Ok(None) => v2_error(
            StatusCode::NOT_FOUND,
            "contribution_unavailable",
            "This contribution is unavailable.",
        ),
        Err(_) => unavailable(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> PublicationInput {
        PublicationInput {
            title: "Synthetic report".into(),
            body: "Synthetic context".into(),
            source_urls: vec!["https://example.test/source".into()],
            observed_on: None,
            review_outcome: "corroborated".into(),
            review_summary: "Checked the document and facility association.".into(),
            target_release_id: None,
        }
    }
    #[test]
    fn requires_scoped_review_and_safe_sources() {
        assert!(validate_publication(&sample()).is_ok());
        let mut value = sample();
        value.review_summary.clear();
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.source_urls = vec!["javascript:alert(1)".into()];
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.source_urls = vec!["https://user:password@example.test/".into()];
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.review_outcome = "verified".into();
        assert!(validate_publication(&value).is_err());
        let mut value = sample();
        value.observed_on = Some("2026-02-30".into());
        assert!(validate_publication(&value).is_err());
    }
}
