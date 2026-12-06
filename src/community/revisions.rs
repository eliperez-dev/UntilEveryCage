//! Private approved-version access and optimistic review snapshot checks.
use super::*;
use tokio_postgres::IsolationLevel;

pub(super) const VERSION: &str = "(SELECT current_version FROM uec.community_contributions c WHERE c.submission_id=s.submission_id AND c.state<>'withdrawn')";
pub(super) fn token(id:Uuid,status:&str,updated:chrono::DateTime<Utc>,version:Option<i32>) -> String {
    digest(json!([id,status,updated,version]).to_string().as_bytes())
}
pub(super) fn valid_token(value:&str) -> bool { value.len()==64 && value.bytes().all(|c|c.is_ascii_digit()||(b'a'..=b'f').contains(&c)) }
pub(super) fn conflict() -> Response {v2_error(StatusCode::CONFLICT,"community_review_conflict","this submission changed; reload the latest review before approving")}
pub(super) fn request_conflict() -> Response {v2_error(StatusCode::CONFLICT,"community_request_conflict","this approval request was already used for different details or another operator")}
pub(super) fn check(expected:Option<&str>,actual:&str) -> Result<(),Response> {
    match expected {
        None=>Err(v2_error(StatusCode::PRECONDITION_REQUIRED,"community_review_required","a current review token is required")),
        Some(value) if !valid_token(value)=>Err(bad("review token is invalid")),
        Some(value) if !constant_time_eq(value.as_bytes(),actual.as_bytes())=>Err(conflict()),
        _=>Ok(())
    }
}
pub(super) async fn current_token(tx:&tokio_postgres::Transaction<'_>,id:Uuid)->Result<String,()> {
    let row=tx.query_one(&format!("SELECT s.status,s.updated_at,{VERSION} FROM uec.community_submissions s WHERE s.submission_id=$1"),&[&id]).await.map_err(|_|())?;
    Ok(token(id,row.get(0),row.get(1),row.get(2)))
}
pub(super) async fn publication(State(api):State<ApiState>,Extension(cs):Extension<CommunityState>,headers:HeaderMap,
    path:Result<Path<Uuid>,PathRejection>)->Response {
    if !cs.config.enabled || !operator_ok(&cs.config,&headers) {return disabled();}
    let Ok(Path(id))=path else{return receipt_not_found()};
    let Ok(mut client)=pool(&api).await else{return unavailable()};
    let Ok(tx)=client.build_transaction().isolation_level(IsolationLevel::RepeatableRead).read_only(true).start().await else{return unavailable()};
    let row=tx.query_opt(&format!("SELECT s.status,s.updated_at,{VERSION},s.kind FROM uec.community_submissions s WHERE s.submission_id=$1 AND s.status NOT IN ('removed','restricted')"),&[&id]).await;
    let row=match row{Ok(Some(row))=>row,Ok(None)=>return receipt_not_found(),Err(_)=>return unavailable()};
    let review_token=token(id,row.get(0),row.get(1),row.get(2));
    // This endpoint is authenticated and never uses the public visibility gate:
    // a held or source-hidden approved version remains a private review source.
    let approved=tx.query_opt("SELECT c.contribution_id,v.version,v.title,v.body,v.source_urls::text,v.observed_on,v.public_username,v.facility_name,v.country_code,v.locality FROM uec.community_contributions c JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id AND v.version=c.current_version WHERE c.submission_id=$1 AND c.state<>'withdrawn'",&[&id]).await;
    let approved=match approved {Ok(value)=>value,Err(_)=>return unavailable()};
    if row.get::<_,Option<i32>>(2).is_some() && approved.is_none(){return unavailable()}
    let publication=approved.map(|v|json!({"contribution_id":v.get::<_,Uuid>(0),"version":v.get::<_,i32>(1),"title":v.get::<_,String>(2),"body":v.get::<_,String>(3),"source_urls":serde_json::from_str::<Value>(v.get::<_,&str>(4)).unwrap_or(Value::Null),"observed_on":v.get::<_,Option<NaiveDate>>(5),"public_username":v.get::<_,Option<String>>(6),"facility_name":v.get::<_,Option<String>>(7),"country_code":v.get::<_,Option<String>>(8),"locality":v.get::<_,Option<String>>(9)}));
    let status:String=row.get(0);
    if tx.commit().await.is_err(){return unavailable()}
    Json(json!({"submission_id":id,"status":status,"review_token":review_token,"publication":publication})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshot_binds_submission_status_timestamp_and_version(){
        let id=Uuid::new_v4();let at=Utc::now();let base=token(id,"held",at,Some(1));
        assert!(valid_token(&base));assert!(check(Some(&base),&base).is_ok());
        assert!(check(None,&base).is_err());assert!(check(Some("invalid"),&base).is_err());
        assert_ne!(base,token(id,"published",at,Some(1)));assert_ne!(base,token(id,"held",at,Some(2)));
        assert_ne!(base,token(Uuid::new_v4(),"held",at,Some(1)));
        assert_ne!(base,token(id,"held",at+chrono::Duration::microseconds(1),Some(1)));
    }
}
