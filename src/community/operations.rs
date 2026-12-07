//! Bounded private operations signals and reversible root-thread controls.
use super::*;
use tokio_postgres::IsolationLevel;

pub(super) fn routes() -> Router<ApiState> {
    Router::new()
        .route("/api/private/community/health", get(health))
        .route("/api/private/community/contributions/{contribution_id}/thread", post(thread))
}

pub(super) async fn record_cleanup(tx: &tokio_postgres::Transaction<'_>, counts: Option<(u64,u64,u64)>) -> Result<(),()> {
    if let Some((contacts,receipts,submissions))=counts {
        tx.execute("INSERT INTO uec.community_maintenance_state(singleton,last_completed_at,contacts_expired,receipts_expired,submissions_expired) VALUES(true,now(),$1,$2,$3) ON CONFLICT(singleton) DO UPDATE SET last_completed_at=excluded.last_completed_at,contacts_expired=excluded.contacts_expired,receipts_expired=excluded.receipts_expired,submissions_expired=excluded.submissions_expired", &[&(contacts as i64),&(receipts as i64),&(submissions as i64)]).await.map_err(|_|())?;
    } else {
        tx.execute("INSERT INTO uec.community_maintenance_state(singleton,last_intake_cleanup_at) VALUES(true,now()) ON CONFLICT(singleton) DO UPDATE SET last_intake_cleanup_at=excluded.last_intake_cleanup_at", &[]).await.map_err(|_|())?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ThreadInput { replies_closed: bool, expected_review_token: Option<String> }
async fn thread(State(api):State<ApiState>,Extension(cs):Extension<CommunityState>,headers:HeaderMap,
    path:Result<Path<Uuid>,PathRejection>,body:Result<Json<ThreadInput>,JsonRejection>) -> Response {
    if !cs.config.enabled || !cs.config.public_enabled { return disabled(); }
    let Some(actor)=operator_identity(&cs.config,&headers) else { return disabled(); };
    let (Ok(Path(id)),Ok(Json(input)))=(path,body) else { return bad("thread request is invalid"); };
    let Ok(mut client)=pool(&api).await else { return unavailable(); };
    let Ok(tx)=client.transaction().await else { return unavailable(); };
    // Match root-publication/removal order: submission, then contribution.
    let submission=tx.query_opt("SELECT s.submission_id FROM uec.community_submissions s WHERE s.submission_id=(SELECT c.submission_id FROM uec.community_contributions c WHERE c.contribution_id=$1 AND c.parent_contribution_id IS NULL) FOR UPDATE",&[&id]).await;
    let submission=match submission{Ok(Some(row))=>row.get::<_,Uuid>(0),Ok(None)=>return receipt_not_found(),Err(_)=>return unavailable()};
    let row=tx.query_opt("SELECT submission_id,replies_closed,target_facility_id,target_source_record_id FROM uec.community_contributions WHERE contribution_id=$1 AND parent_contribution_id IS NULL AND uec.community_contribution_retained(contribution_id) FOR UPDATE", &[&id]).await;
    let row=match row {Ok(Some(row))=>row,Ok(None)=>return receipt_not_found(),Err(_)=>return unavailable()};
    match references::available(&api,row.get(2),row.get(3)).await {Ok(true)=>{},Ok(false)=>return receipt_not_found(),Err(())=>return unavailable()}
    let current=match revisions::current_token(&tx,submission).await{Ok(value)=>value,Err(_)=>return unavailable()};
    if let Err(response)=revisions::check(input.expected_review_token.as_deref(),&current){return response}
    if row.get::<_,bool>(1)!=input.replies_closed {
        if tx.execute("UPDATE uec.community_contributions SET replies_closed=$2 WHERE contribution_id=$1", &[&id,&input.replies_closed]).await.is_err()
            || tx.execute("UPDATE uec.community_submissions SET updated_at=clock_timestamp() WHERE submission_id=$1",&[&submission]).await.is_err()
            || record_operator_event(&tx,row.get(0),if input.replies_closed {"close_thread"}else{"reopen_thread"},"operator_review",None,None,&actor).await.is_err() { return unavailable(); }
    }
    let review_token=match revisions::current_token(&tx,submission).await{Ok(value)=>value,Err(_)=>return unavailable()};
    if tx.commit().await.is_err() { return unavailable(); }
    Json(json!({"contribution_id":id,"replies_closed":input.replies_closed,"review_token":review_token})).into_response()
}

async fn health(State(api):State<ApiState>,Extension(cs):Extension<CommunityState>,headers:HeaderMap) -> Response {
    if !cs.config.enabled || !operator_ok(&cs.config,&headers) { return disabled(); }
    let Ok(mut client)=pool(&api).await else { return unavailable(); };
    let Ok(tx)=client.build_transaction().isolation_level(IsolationLevel::RepeatableRead).read_only(true).start().await else { return unavailable(); };
    let queue=tx.query_one("SELECT count(*) FILTER(WHERE status IN ('received','held')),min(created_at) FILTER(WHERE status IN ('received','held')),count(*) FILTER(WHERE kind='report' AND status IN ('received','held')),count(*) FILTER(WHERE kind='report' AND status IN ('received','held') AND claim->>'report_reason'='privacy'),now(),count(*) FILTER(WHERE status IN ('received','held','screened') AND claim<>'{}'::jsonb AND created_at+($1::bigint*interval '1 day')<=now()+interval '30 days') FROM uec.community_submissions", &[&cs.config.retention_days]).await;
    let Ok(queue)=queue else { return unavailable(); };
    // No destination, message, provider response or credential leaves the outbox.
    // Completed pre-migration jobs remain explicitly unknown, never successful.
    let mail_relation=if cs.config.subscriptions_enabled { "(SELECT finished_at,expires_at,attempts,created_at,delivery_outcome FROM uec.community_email_outbox UNION ALL SELECT finished_at,expires_at,attempts,created_at,outcome AS delivery_outcome FROM uec.community_thread_mail) mail" } else { "uec.community_email_outbox" };
    let email=tx.query_one(&format!("SELECT count(*) FILTER(WHERE finished_at IS NULL AND expires_at>now()),count(*) FILTER(WHERE finished_at IS NULL AND expires_at>now() AND attempts>0),count(*) FILTER(WHERE delivery_outcome='failed' OR (finished_at IS NULL AND expires_at<=now())),CASE WHEN count(*) FILTER(WHERE finished_at IS NULL AND expires_at>now() AND created_at IS NULL)>0 THEN NULL ELSE min(created_at) FILTER(WHERE finished_at IS NULL AND expires_at>now()) END,count(*) FILTER(WHERE finished_at IS NOT NULL AND delivery_outcome IS NULL) FROM {mail_relation}"), &[]).await;
    let Ok(email)=email else { return unavailable(); };
    let budget=if let Some(config)=&cs.config.email {
        let row=match tx.query_one("SELECT COALESCE((SELECT attempts FROM uec.community_email_send_budget WHERE period='day' AND starts_on=(now() AT TIME ZONE 'UTC')::date),0),COALESCE((SELECT attempts FROM uec.community_email_send_budget WHERE period='month' AND starts_on=date_trunc('month',now() AT TIME ZONE 'UTC')::date),0)",&[]).await {Ok(row)=>row,Err(_)=>return unavailable()};
        json!({"daily_used":row.get::<_,i64>(0),"monthly_used":row.get::<_,i64>(1),"daily_cap":config.daily_cap,"monthly_cap":config.monthly_cap})
    }else{Value::Null};
    let maintenance=tx.query_opt("SELECT last_completed_at,last_intake_cleanup_at,contacts_expired,receipts_expired,submissions_expired FROM uec.community_maintenance_state WHERE singleton", &[]).await;
    let Ok(maintenance)=maintenance else { return unavailable(); };
    let maintenance=maintenance.map(|row|json!({"last_completed_at":row.get::<_,Option<chrono::DateTime<Utc>>>(0),"last_intake_cleanup_at":row.get::<_,Option<chrono::DateTime<Utc>>>(1),"contacts_expired":row.get::<_,i64>(2),"receipts_expired":row.get::<_,i64>(3),"submissions_expired":row.get::<_,i64>(4)}))
        .unwrap_or(json!({"last_completed_at":null,"last_intake_cleanup_at":null,"contacts_expired":0,"receipts_expired":0,"submissions_expired":0}));
    if tx.commit().await.is_err() { return unavailable(); }
    Json(json!({"as_of":queue.get::<_,chrono::DateTime<Utc>>(4),
        "queue":{"pending_count":queue.get::<_,i64>(0),"oldest_pending_at":queue.get::<_,Option<chrono::DateTime<Utc>>>(1),"unresolved_reports":queue.get::<_,i64>(2),"privacy_reports":queue.get::<_,i64>(3),"expiring_soon":queue.get::<_,i64>(5)},
        "email":{"budget":budget,"enabled":cs.config.email.is_some(),"pending":email.get::<_,i64>(0),"retrying":email.get::<_,i64>(1),"failed":email.get::<_,i64>(2),"oldest_pending_at":email.get::<_,Option<chrono::DateTime<Utc>>>(3),"unknown_finished":email.get::<_,i64>(4)},"maintenance":maintenance})).into_response()
}
