//! Operator-only queue queries and payload-free decision history.
use super::*;
use tokio_postgres::IsolationLevel;

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct QueueQuery {
    limit: Option<i64>, status: Option<String>, kind: Option<String>, q: Option<String>,
    sort: Option<String>, after: Option<String>,
}
fn cursor(at: chrono::DateTime<Utc>, id: Uuid, scope: &str) -> String {
    format!("{}|{}|{}", at.to_rfc3339(), id, digest(scope.as_bytes()))
}
fn read_cursor(value: Option<&str>, scope: &str) -> Result<Option<(chrono::DateTime<Utc>, Uuid)>, ()> {
    let Some(value) = value else { return Ok(None); };
    if value.len() > 256 { return Err(()); }
    let mut parts = value.split('|');
    let at = chrono::DateTime::parse_from_rfc3339(parts.next().ok_or(())?).map_err(|_| ())?.with_timezone(&Utc);
    let id = Uuid::parse_str(parts.next().ok_or(())?).map_err(|_| ())?;
    if parts.next() != Some(digest(scope.as_bytes()).as_str()) || parts.next().is_some() { return Err(()); }
    Ok(Some((at, id)))
}
fn validate_query(q: &QueueQuery) -> Result<(i64, String, String), &'static str> {
    let limit = q.limit.unwrap_or(50);
    if !(1..=50).contains(&limit) { return Err("limit must be between 1 and 50"); }
    if q.status.as_deref().is_some_and(|s| !["received","held","screened","rejected","restricted","removed","published","resolved"].contains(&s)) {
        return Err("status is invalid");
    }
    if q.kind.as_deref().is_some_and(|s| !["facility","evidence","general","reply","correction","duplicate","privacy_removal","bug","report"].contains(&s)) {
        return Err("kind is invalid");
    }
    let search = q.q.as_deref().unwrap_or("").trim().to_string();
    if search.chars().count() > 160 || search.len() > 640 || search.chars().any(char::is_control) { return Err("search must be at most 160 characters without control characters"); }
    let sort = q.sort.as_deref().unwrap_or("oldest");
    if !["oldest","newest","privacy_first"].contains(&sort) { return Err("sort must be oldest, newest or privacy_first"); }
    Ok((limit, search, sort.to_string()))
}
const FILTER: &str = "(($1::text IS NULL AND s.status IN ('received','held')) OR s.status=$1)
    AND ($2::text IS NULL OR s.kind=$2)
    AND ($3::text IS NULL OR (COALESCE(s.claim->>'title','') ILIKE $3 ESCAPE E'\\\\'
        OR COALESCE(s.claim->>'label','') ILIKE $3 ESCAPE E'\\\\'
        OR COALESCE(s.claim->>'public_username','') ILIKE $3 ESCAPE E'\\\\'))";
const PRIORITY: &str = "CASE WHEN s.status IN ('received','held') AND (s.kind='privacy_removal' OR (s.kind='report' AND s.claim->>'report_reason'='privacy')) THEN 0 ELSE 1 END";

pub(super) async fn queue(State(api): State<ApiState>, Extension(cs): Extension<CommunityState>, headers: HeaderMap,
    query: Result<Query<QueueQuery>, QueryRejection>) -> Response {
    if !cs.config.enabled { return disabled(); }
    let Some(actor) = operator_identity(&cs.config, &headers) else { return disabled(); };
    let Ok(Query(q)) = query else { return bad("query parameters are invalid"); };
    let (limit, search, sort) = match validate_query(&q) { Ok(value) => value, Err(message) => return bad(message) };
    let scope = json!([q.status,q.kind,search,sort]).to_string();
    // Only priority ordering carries an additional rank. Existing queue/history
    // cursor formats retain their contracts and remain bound to query scope.
    let (rank,position) = if sort=="privacy_first" {
        match q.after.as_deref() {
            None=>(None,None),
            Some(value)=>{let Some((rank,rest))=value.split_once(':') else {return bad("queue cursor is invalid for this query")};
                let rank=match rank {"0"=>0i32,"1"=>1i32,_=>return bad("queue cursor is invalid for this query")};
                let Ok(Some(position))=read_cursor(Some(rest),&scope) else {return bad("queue cursor is invalid for this query")};
                (Some(rank),Some(position))}
        }
    } else { (None,match read_cursor(q.after.as_deref(), &scope) { Ok(value) => value, Err(_) => return bad("queue cursor is invalid for this query") }) };
    let after_at = position.as_ref().map(|(at,_)| *at);
    let after_id = position.as_ref().map(|(_,id)| *id);
    let pattern = if search.is_empty() { None } else { Some(format!("%{}%", search.replace('\\',"\\\\").replace('%',"\\%").replace('_',"\\_"))) };
    let Ok(mut client) = pool(&api).await else { return unavailable(); };
    let Ok(tx) = client.build_transaction().isolation_level(IsolationLevel::RepeatableRead).read_only(true).start().await else { return unavailable(); };
    let contact = if cs.config.email.is_some() { "s.status NOT IN ('restricted','removed') AND s.claim <> '{}'::jsonb AND EXISTS (SELECT 1 FROM uec.community_submission_contacts c WHERE c.submission_id=s.submission_id AND c.email_updates AND c.expires_at>now())" } else { "false" };
    let direction = if sort == "newest" { "DESC" } else { "ASC" };
    let comparison = if sort == "newest" { "<" } else { ">" };
    let version=revisions::VERSION;
    let report_target="(CASE WHEN s.kind='report' AND s.claim->>'target_contribution_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (s.claim->>'target_contribution_id')::uuid END)";
    let fields=format!("s.submission_id,s.kind,s.status,s.claim::text,s.created_at,s.updated_at,{contact},(SELECT contribution_id FROM uec.community_contributions c WHERE c.submission_id=s.submission_id AND c.state='published'),(SELECT replies_closed FROM uec.community_contributions c WHERE c.submission_id=s.submission_id AND c.state='published' AND c.parent_contribution_id IS NULL),(SELECT submission_id FROM uec.community_contributions c WHERE c.contribution_id={report_target} AND uec.community_contribution_retained(c.contribution_id)),({PRIORITY}),{version},(SELECT json_build_array(t.submission_id,t.status,t.updated_at,c.current_version)::text FROM uec.community_contributions c JOIN uec.community_submissions t ON t.submission_id=c.submission_id WHERE c.contribution_id={report_target} AND uec.community_contribution_retained(c.contribution_id)),(s.moderator_operator_id IS NOT NULL)");
    let statement=if sort=="privacy_first" {
        format!("SELECT {fields} FROM uec.community_submissions s WHERE {FILTER} AND ($4::timestamptz IS NULL OR (({PRIORITY}),s.created_at,s.submission_id)>($7::int,$4,$5::uuid)) ORDER BY ({PRIORITY}),s.created_at,s.submission_id LIMIT $6")
    } else {format!("SELECT {fields} FROM uec.community_submissions s WHERE {FILTER} AND ($4::timestamptz IS NULL OR (s.created_at,s.submission_id) {comparison} ($4,$5::uuid)) ORDER BY s.created_at {direction},s.submission_id {direction} LIMIT $6")};
    let rows=if sort=="privacy_first" {tx.query(&statement,&[&q.status,&q.kind,&pattern,&after_at,&after_id,&(limit+1),&rank]).await}
        else {tx.query(&statement,&[&q.status,&q.kind,&pattern,&after_at,&after_id,&(limit+1)]).await};
    let Ok(mut rows)=rows else {return unavailable()};
    let Ok(count) = tx.query_one(&format!("SELECT count(*) FROM uec.community_submissions s WHERE {FILTER}"), &[&q.status,&q.kind,&pattern]).await else { return unavailable(); };
    let Ok(pending) = tx.query_one("SELECT count(*) FROM uec.community_submissions WHERE status IN ('received','held')", &[]).await else { return unavailable(); };
    let has_more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next = if has_more { rows.last().map(|row| {let cursor=cursor(row.get(4),row.get(0),&scope);if sort=="privacy_first" {format!("{}:{cursor}",row.get::<_,i32>(10))}else{cursor}}) } else { None };
    let submissions: Vec<Value> = rows.iter().map(|row| {
        let claim: Value = serde_json::from_str(row.get::<_, &str>(3)).unwrap_or_else(|_|json!({}));
        let mut item = json!({"submission_id":row.get::<_,Uuid>(0),"kind":row.get::<_,String>(1),"status":row.get::<_,String>(2),"created_at":row.get::<_,chrono::DateTime<Utc>>(4),"updated_at":row.get::<_,chrono::DateTime<Utc>>(5)});
        if let (Some(fields),Value::Object(claim)) = (item.as_object_mut(),claim) { fields.extend(claim); }
        let created:chrono::DateTime<Utc>=row.get(4);
        let expires=created+chrono::Duration::days(cs.config.retention_days);
        item["private_payload_expires_at"]=json!(expires);
        item["author_role"]=json!(if row.get::<_,bool>(13) {"moderator"} else {"community"});
        item["expiry_warning"]=json!(["received","held","screened"].contains(&row.get::<_,&str>(2)) && expires<=Utc::now()+chrono::Duration::days(30) && row.get::<_,&str>(3)!="{}");
        if row.get::<_,bool>(6) { item["email_reply_available"]=json!(true); }
        if let Some(id) = row.get::<_,Option<Uuid>>(7) { item["published_contribution_id"]=json!(id); }
        item["review_token"]=json!(revisions::token(row.get(0),row.get(2),row.get(5),row.get(11)));
        item["publication_version"]=json!(row.get::<_,Option<i32>>(11));
        if let Some(closed)=row.get::<_,Option<bool>>(8) {item["replies_closed"]=json!(closed);}
        if let Some(id)=row.get::<_,Option<Uuid>>(9) {item["reported_submission_id"]=json!(id);}
        if let Some(value)=row.get::<_,Option<String>>(12) {
            if let Ok((id,status,updated,version))=serde_json::from_str::<(Uuid,String,chrono::DateTime<Utc>,Option<i32>)>(&value) {
                item["reported_review_token"]=json!(revisions::token(id,&status,updated,version));
            }
        }
        item
    }).collect();
    if tx.commit().await.is_err() { return unavailable(); }
    Json(json!({"submissions":submissions,"pending_count":pending.get::<_,i64>(0),"matching_count":count.get::<_,i64>(0),"next_cursor":next,"operator":actor})).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct HistoryQuery { limit: Option<i64>, before: Option<String> }
pub(super) async fn history(State(api): State<ApiState>, Extension(cs): Extension<CommunityState>, headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>, query: Result<Query<HistoryQuery>, QueryRejection>) -> Response {
    if !cs.config.enabled || !operator_ok(&cs.config,&headers) { return disabled(); }
    let (Ok(Path(id)),Ok(Query(q))) = (path,query) else { return bad("history query is invalid"); };
    let limit = q.limit.unwrap_or(20);
    if !(1..=50).contains(&limit) { return bad("limit must be between 1 and 50"); }
    let scope = format!("history:{id}");
    let position = match read_cursor(q.before.as_deref(),&scope) { Ok(value) => value, Err(_) => return bad("history cursor is invalid") };
    let at = position.as_ref().map(|(at,_)| *at); let event = position.as_ref().map(|(_,id)| *id);
    let Ok(client) = pool(&api).await else { return unavailable(); };
    match client.query_opt("SELECT 1 FROM uec.community_submissions WHERE submission_id=$1",&[&id]).await {
        Ok(Some(_)) => {}, Ok(None) => return receipt_not_found(), Err(_) => return unavailable(),
    }
    let Ok(mut rows) = client.query("SELECT event_id,action,reason_code,actor_role,operator_id,operator_label,occurred_at FROM uec.community_submission_events WHERE submission_id=$1 AND ($2::timestamptz IS NULL OR (occurred_at,event_id)<($2,$3::uuid)) ORDER BY occurred_at DESC,event_id DESC LIMIT $4",&[&id,&at,&event,&(limit+1)]).await else { return unavailable(); };
    let has_more = rows.len() > limit as usize; rows.truncate(limit as usize);
    let next = if has_more { rows.last().map(|row|cursor(row.get(6),row.get(0),&scope)) } else { None };
    let events: Vec<Value> = rows.iter().map(|row|json!({"event_id":row.get::<_,Uuid>(0),"action":row.get::<_,String>(1),"reason_code":row.get::<_,String>(2),"actor_role":row.get::<_,String>(3),"operator_id":row.get::<_,Option<String>>(4),"operator_label":row.get::<_,Option<String>>(5),"occurred_at":row.get::<_,chrono::DateTime<Utc>>(6)})).collect();
    Json(json!({"events":events,"next_cursor":next})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn query_bounds_and_cursor_scope() {
        let mut query=QueueQuery::default();assert!(validate_query(&query).is_ok());
        query.kind=Some("invalid".into());assert!(validate_query(&query).is_err());query.kind=None;
        query.q=Some("x".repeat(161));assert!(validate_query(&query).is_err());
        query.q=Some("hello\nworld".into());assert!(validate_query(&query).is_err());
        query.q=None;query.sort=Some("random".into());assert!(validate_query(&query).is_err());
        let value=cursor(Utc::now(),Uuid::new_v4(),"same scope");
        assert!(read_cursor(Some(&value),"same scope").unwrap().is_some());
        assert!(read_cursor(Some(&value),"different scope").is_err());
        assert!(read_cursor(Some("invalid"),"same scope").is_err());
    }
}


