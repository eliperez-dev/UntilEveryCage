use super::{
    CommunityState, bad, disabled, operator_identity, record_operator_event, pool, receipt_not_found, unavailable, valid_email,
};
use crate::ApiState;
use axum::{
    Json,
    extract::rejection::{JsonRejection, PathRejection},
    extract::{Extension, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use std::{sync::Arc, time::Duration};
use tokio::sync::Notify;
use tokio_postgres::Error;
use uuid::Uuid;

const CONFIRMATION_INTRO: &str = "We received your contribution.";

#[derive(Clone)]
pub(super) struct Config {
    api_key: String,
    sender: String,
    reviewer: String,
    site_origin: String,
    wake: Arc<Notify>,
    unsubscribe_key: String,
    pub(super) daily_cap: i64,
    pub(super) webhook_secret: Option<String>,
    pub(super) monthly_cap: i64,
}

impl Config {
    #[cfg(test)]
    pub(super) fn subscription_test_config()->Self {
        Self { api_key:"dummy-subscription-test-key".into(),sender:"sender@example.test".into(),reviewer:"reviewer@example.test".into(),site_origin:"https://example.test".into(),wake:Arc::new(Notify::new()),unsubscribe_key:"dummy-test-signing-key".repeat(2),daily_cap:90,monthly_cap:2700,webhook_secret:Some("whsec_c3ludGhldGljLXNpZ25pbmcta2V5LTEyMzQ1Ng==".into()) }
    }
    pub(super) fn from_env() -> Result<Self, String> {
        fn required(name: &str) -> Result<String, String> {
            std::env::var(name)
                .ok()
                .filter(|value| !value.is_empty() && !value.chars().any(char::is_control))
                .ok_or_else(|| format!("{name} is required for community email"))
        }
        let sender = required("UEC_COMMUNITY_EMAIL_FROM")?;
        let reviewer = required("UEC_COMMUNITY_EMAIL_INBOX")?;
        if !valid_email(&sender) || !valid_email(&reviewer) {
            return Err("community email sender and inbox must be email addresses".into());
        }
        let site = required("UEC_COMMUNITY_EMAIL_SITE_URL")?;
        let site = reqwest::Url::parse(&site)
            .ok()
            .filter(|url| {
                url.scheme() == "https"
                    && url.host_str().is_some()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.path() == "/"
                    && url.query().is_none()
                    && url.fragment().is_none()
            })
            .ok_or("UEC_COMMUNITY_EMAIL_SITE_URL must be an HTTPS origin")?;
        fn cap(name:&str,default:i64)->Result<i64,String>{
            let value=std::env::var(name).ok().map(|s|s.parse::<i64>()).transpose().map_err(|_|format!("{name} must be positive"))?.unwrap_or(default);
            if value<=0 || value>1_000_000 {return Err(format!("{name} must be between 1 and 1000000"))} Ok(value)
        }
        let unsubscribe_key=required("UEC_COMMUNITY_EMAIL_UNSUBSCRIBE_KEY")?;
        if !(32..=512).contains(&unsubscribe_key.len()){return Err("email unsubscribe key must be 32 to 512 bytes".into())}
        Ok(Self {
            api_key: required("UEC_COMMUNITY_EMAIL_API_KEY")?,
            sender,
            reviewer,
            site_origin: site.origin().ascii_serialization(),
            wake: Arc::new(Notify::new()),
            webhook_secret: std::env::var("UEC_COMMUNITY_EMAIL_WEBHOOK_SECRET").ok(),
            unsubscribe_key,daily_cap:cap("UEC_COMMUNITY_EMAIL_DAILY_CAP",90)?,monthly_cap:cap("UEC_COMMUNITY_EMAIL_MONTHLY_CAP",2700)?,
        })
    }

    pub(super) fn confirmation(&self, submission_id: Uuid, receipt: &str) -> String {
        format!(
            "{CONFIRMATION_INTRO} Follow its status using your private link:\n\n{}/#/contribution-status?submission_id={submission_id}&receipt_secret={receipt}",
            self.site_origin
        )
    }

    pub(super) fn subscription_token(&self,purpose:&str,id:Uuid)->String {
        use hmac::{Hmac,Mac,KeyInit};
        let mut mac=Hmac::<sha2_mac::Sha256>::new_from_slice(self.unsubscribe_key.as_bytes()).expect("configured key");
        mac.update(b"uec-thread-subscription-v1:");mac.update(purpose.as_bytes());mac.update(id.as_bytes());
        mac.finalize().into_bytes().iter().map(|b|format!("{b:02x}")).collect()
    }
    pub(super) fn site_origin(&self)->&str { &self.site_origin }
    pub(super) fn message(&self,to:&str,subject:&str,text:&str)->serde_json::Value { json!({"from":self.sender,"to":[to],"reply_to":self.reviewer,"subject":subject,"text":text}) }
    pub(super) async fn send(&self,http:&reqwest::Client,endpoint:&str,id:Uuid,message:&serde_json::Value)->Result<reqwest::StatusCode,reqwest::Error> {
        http.post(endpoint).bearer_auth(&self.api_key).header("Idempotency-Key",id.to_string()).json(message).send().await.map(|r|r.status())
    }
    fn unsubscribe_token(&self,id:Uuid)->String {
        use hmac::{Hmac,Mac,KeyInit};
        let mut mac=Hmac::<sha2_mac::Sha256>::new_from_slice(self.unsubscribe_key.as_bytes()).expect("HMAC accepts configured key");
        mac.update(b"uec-submission-email-unsubscribe-v1:");mac.update(id.as_bytes());
        mac.finalize().into_bytes().iter().map(|b|format!("{b:02x}")).collect()
    }
    fn unsubscribe_link(&self,id:Uuid)->String {format!("{}/#/email-preferences?submission_id={id}&token={}",self.site_origin,self.unsubscribe_token(id))}
    pub(super) fn wake_worker(&self) {
        self.wake.notify_one();
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct UnsubscribeInput {submission_id:Uuid,token:String}
pub(super) async fn unsubscribe(axum::extract::State(api):axum::extract::State<ApiState>,
    axum::extract::Extension(cs):axum::extract::Extension<CommunityState>,
    body:Result<Json<UnsubscribeInput>,JsonRejection>)->Response {
    let Some(config)=cs.config.email.as_ref().filter(|_|cs.config.enabled) else{return disabled()};
    let Ok(Json(input))=body else{return bad("unsubscribe request is invalid")};
    if input.token.len()!=64 || !super::constant_time_eq(input.token.as_bytes(),config.unsubscribe_token(input.submission_id).as_bytes()){return super::receipt_not_found()}
    let Ok(mut client)=pool(&api).await else{return unavailable()};
    let Ok(tx)=client.transaction().await else{return unavailable()};
    // Match sender/removal lock order: submission, then contact. Contact deletion
    // also cancels pending recipient email jobs, without changing public content.
    if tx.query_opt("SELECT submission_id FROM uec.community_submissions WHERE submission_id=$1 FOR UPDATE",&[&input.submission_id]).await.is_err()
        || tx.execute("DELETE FROM uec.community_submission_contacts WHERE submission_id=$1",&[&input.submission_id]).await.is_err()
        || tx.commit().await.is_err(){return unavailable()}
    Json(json!({"unsubscribed":true})).into_response()
}

pub(super) async fn enqueue(
    tx: &deadpool_postgres::Transaction<'_>,
    id: Uuid,
    submission: Uuid,
    kind: &str,
    content: Option<&str>,
) -> Result<u64, Error> {
    tx.execute(
        "INSERT INTO uec.community_email_outbox (id, submission_id, contact_submission_id, kind, content, budget_defer_allowed)
         SELECT $1::uuid, $2::uuid, CASE WHEN $3::text = 'reviewer_alert' THEN NULL ELSE $2::uuid END, $3::text, $4::text, true
         WHERE $3 = 'reviewer_alert' OR EXISTS (
             SELECT 1 FROM uec.community_submission_contacts
             WHERE submission_id = $2 AND email_updates AND (expires_at IS NULL OR expires_at > now())
         )
         ON CONFLICT (id) DO NOTHING",
        &[&id, &submission, &kind, &content],
    ).await
}

pub(super) fn status_message(status: &str) -> Option<&'static str> {
    match status {
        "held" => Some("Your contribution is awaiting further review."),
        "screened" => Some("The privacy review of your submission is complete."),
        "rejected" => Some("Your submission was not accepted."),
        "published" => Some("A moderator has approved your contribution for Community."),
        "resolved" => Some("A moderator has completed the review of your report."),
        _ => None,
    }
}

fn contributor_subject(kind: &str, content: &str) -> &'static str {
    match kind {
        "reply" => "Reply to your contribution",
        // Confirmations already use status_update in the restricted outbox.
        "status_update" if content.starts_with(CONFIRMATION_INTRO) => "Contribution received",
        _ => "Contribution update",
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Reply {
    request_id: Uuid,
    message: String,
}

pub(super) async fn reply(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<Reply>, JsonRejection>,
) -> Response {
    if cs.config.email.is_none() {
        return disabled();
    }
    let Some(actor) = operator_identity(&cs.config, &headers) else { return disabled(); };
    let Ok(Path(submission)) = path else {
        return bad("submission ID is invalid");
    };
    let Ok(Json(reply)) = body else {
        return bad("reply is invalid");
    };
    let message = reply.message.trim();
    if message.is_empty() || message.len() > 2000 || message.contains('\0') {
        return bad("reply must contain 1 to 2000 bytes");
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    let row = tx
        .query_opt(
            "SELECT 1 FROM uec.community_submissions
         WHERE submission_id = $1 AND status NOT IN ('restricted','removed')
          AND (claim <> '{}'::jsonb OR EXISTS (SELECT 1 FROM uec.community_submission_contacts c WHERE c.submission_id=uec.community_submissions.submission_id AND c.email_updates AND c.expires_at IS NULL)) FOR UPDATE",
            &[&submission],
        )
        .await;
    match row {
        Ok(Some(_)) => {}
        Ok(None) => return receipt_not_found(),
        Err(_) => return unavailable(),
    }
    let queued_new = match enqueue(&tx, reply.request_id, submission, "reply", Some(message)).await {
        Ok(1) => true,
        Ok(_) => match tx
            .query_opt(
                "SELECT 1 FROM uec.community_email_outbox
             WHERE id = $1 AND submission_id = $2 AND kind = 'reply'",
                &[&reply.request_id, &submission],
            )
            .await
        {
            Ok(Some(_)) => false,
            Ok(None) => return bad("email follow-up is unavailable for this submission"),
            Err(_) => return unavailable(),
        },
        Err(_) => return unavailable(),
    };
    if queued_new && record_operator_event(&tx,submission,"email_reply","operator_review",None,None,&actor).await.is_err() { return unavailable(); }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    (StatusCode::ACCEPTED, Json(json!({"queued":true}))).into_response()
}

#[derive(Debug, PartialEq, Eq)]
enum Delivery {
    Accepted,
    Retry,
    Failed,
}

fn classify_delivery(status: Result<reqwest::StatusCode, reqwest::Error>) -> Delivery {
    match status {
        Ok(code) if code.is_success() => Delivery::Accepted,
        Ok(code) if code.is_server_error() || matches!(code.as_u16(), 408 | 409 | 429) => {
            Delivery::Retry
        }
        Ok(_) => Delivery::Failed,
        Err(_) => Delivery::Retry,
    }
}

// A reservation commits before networking. A process crash cannot erase its
// budget use or reopen a retry window beyond Resend's 24-hour idempotency cache.
enum Reserved { Idle, Processed, Ready { id:Uuid, attempt:i32 } }
pub(super) async fn reserve_budget(tx: &deadpool_postgres::Transaction<'_>, config: &Config) -> Result<Option<chrono::DateTime<chrono::Utc>>, ()> {
    tx.query_one("SELECT pg_advisory_xact_lock(773624109)",&[]).await.map_err(|_|())?;
    let periods=tx.query_one("SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date,date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC')::date",&[]).await.map_err(|_|())?;
    let day:chrono::NaiveDate=periods.get(0);let month:chrono::NaiveDate=periods.get(1);
    let mut defer:Option<chrono::DateTime<chrono::Utc>>=None;
    for (period,start,cap) in [("day",day,config.daily_cap),("month",month,config.monthly_cap)] {
        tx.execute("INSERT INTO uec.community_email_send_budget(period,starts_on,attempts) VALUES($1,$2,0) ON CONFLICT DO NOTHING",&[&period,&start]).await.map_err(|_|())?;
        let row=tx.query_one("SELECT attempts,CASE WHEN $1='day' THEN (starts_on+1)::timestamp AT TIME ZONE 'UTC' ELSE (starts_on+interval '1 month')::timestamp AT TIME ZONE 'UTC' END FROM uec.community_email_send_budget WHERE period=$1 AND starts_on=$2",&[&period,&start]).await.map_err(|_|())?;
        if row.get::<_,i64>(0)>=cap {let next:chrono::DateTime<chrono::Utc>=row.get(1);defer=Some(defer.map_or(next,|old|old.max(next)));}
    }
    if defer.is_some() { return Ok(defer); }
    tx.execute("UPDATE uec.community_email_send_budget SET attempts=attempts+1 WHERE (period='day' AND starts_on=$1) OR (period='month' AND starts_on=$2)",&[&day,&month]).await.map_err(|_|())?;
    Ok(None)
}

async fn reserve_next(pool:&deadpool_postgres::Pool,config:&Config)->Result<Reserved,()> {
    let mut client=pool.get().await.map_err(|_|())?;
    let tx=client.transaction().await.map_err(|_|())?;
    let row=tx.query_opt("SELECT o.id,o.attempts,o.kind,c.email FROM uec.community_email_outbox o JOIN uec.community_submissions s USING(submission_id) LEFT JOIN uec.community_submission_contacts c ON c.submission_id=o.contact_submission_id AND c.email_updates AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp()) WHERE o.finished_at IS NULL AND o.attempts<5 AND o.next_attempt_at<=clock_timestamp() AND o.expires_at>clock_timestamp() AND s.status NOT IN ('restricted','removed') AND (s.claim<>'{}'::jsonb OR (o.kind<>'reviewer_alert' AND c.expires_at IS NULL AND c.email_updates)) ORDER BY (o.kind='reviewer_alert'),o.next_attempt_at,o.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED",&[]).await.map_err(|_|())?;
    let Some(row)=row else{return Ok(Reserved::Idle)};
    let id:Uuid=row.get(0);let previous:i32=row.get(1);
    if tx.query_opt("SELECT id FROM uec.community_email_outbox WHERE id=$1 AND attempts=$2 AND finished_at IS NULL AND next_attempt_at<=clock_timestamp() AND expires_at>clock_timestamp() FOR UPDATE SKIP LOCKED",&[&id,&previous]).await.map_err(|_|())?.is_none(){return Ok(Reserved::Idle)}
    if row.get::<_,&str>(2)!="reviewer_alert" && row.get::<_,Option<String>>(3).is_none() {
        tx.execute("UPDATE uec.community_email_outbox SET finished_at=clock_timestamp(),content=NULL,delivery_outcome='failed' WHERE id=$1",&[&id]).await.map_err(|_|())?;
        tx.commit().await.map_err(|_|())?;return Ok(Reserved::Processed)
    }
    if let Some(next)=reserve_budget(&tx,config).await? {
        // Only jobs known never to have attempted delivery can extend. Legacy
        // jobs and attempted jobs retain their existing bounded retry deadline.
        tx.execute("UPDATE uec.community_email_outbox SET next_attempt_at=$2::timestamptz,expires_at=CASE WHEN attempts=0 AND budget_defer_allowed THEN GREATEST(expires_at,$2::timestamptz+interval '1 day') ELSE expires_at END WHERE id=$1",&[&id,&next]).await.map_err(|_|())?;
        tx.commit().await.map_err(|_|())?;return Ok(Reserved::Processed)
    }
    let attempt=previous+1;
    tx.execute("UPDATE uec.community_email_outbox SET attempts=$2,next_attempt_at=clock_timestamp()+interval '30 seconds',expires_at=LEAST(expires_at,clock_timestamp()+interval '24 hours') WHERE id=$1",&[&id,&attempt]).await.map_err(|_|())?;
    tx.commit().await.map_err(|_|())?;
    Ok(Reserved::Ready{id,attempt})
}

pub(super) async fn deliver_next(pool:&deadpool_postgres::Pool,http:&reqwest::Client,config:&Config,endpoint:&str)->Result<bool,()> {
    let (id,attempt)=match reserve_next(pool,config).await? {
        Reserved::Idle=>return Ok(false),Reserved::Processed=>return Ok(true),Reserved::Ready{id,attempt}=>(id,attempt),
    };
    let mut client=pool.get().await.map_err(|_|())?;
    let tx=client.transaction().await.map_err(|_|())?;
    // Recheck eligibility after reserving, then retain the submission/outbox
    // locks during the bounded send. Unsubscribe/removal uses this lock order.
    let row=tx.query_opt("SELECT o.submission_id,o.kind,o.content,c.email,o.budget_defer_allowed FROM uec.community_email_outbox o JOIN uec.community_submissions s USING(submission_id) LEFT JOIN uec.community_submission_contacts c ON c.submission_id=o.contact_submission_id AND c.email_updates AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp()) WHERE o.id=$1 AND o.attempts=$2 AND o.finished_at IS NULL AND o.expires_at>clock_timestamp() AND s.status NOT IN ('restricted','removed') AND (s.claim<>'{}'::jsonb OR (o.kind<>'reviewer_alert' AND c.expires_at IS NULL AND c.email_updates)) FOR UPDATE OF s",&[&id,&attempt]).await.map_err(|_|())?;
    let Some(row)=row else{return Ok(true)};
    if tx.query_opt("SELECT id FROM uec.community_email_outbox WHERE id=$1 AND attempts=$2 AND finished_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE",&[&id,&attempt]).await.map_err(|_|())?.is_none(){return Ok(true)}
    let reference:Uuid=row.get(0);let kind:String=row.get(1);let content:Option<String>=row.get(2);let contact:Option<String>=row.get(3);
    let message=if kind=="reviewer_alert" {Some((config.reviewer.as_str(),format!("New contribution {reference}"),format!("Open the review queue: {}/#/contribution-review\n\nReference: {reference}",config.site_origin)))}
    else {contact.as_deref().zip(content).map(|(to,content)|{
        let text=if row.get::<_,bool>(4){format!("{content}\n\nReference: {reference}\n\nStop emails about this submission: {}\nWe only send submission updates and moderator follow-ups, never promotions.",config.unsubscribe_link(reference))}else{format!("{content}\n\nReference: {reference}")};
        (to,contributor_subject(&kind,&content).to_owned(),text)
    })};
    let delivery=if let Some((to,subject,text))=message {
        classify_delivery(http.post(endpoint).bearer_auth(&config.api_key).header("Idempotency-Key",id.to_string()).json(&json!({"from":config.sender,"to":[to],"reply_to":config.reviewer,"subject":subject,"text":text})).send().await.map(|response|response.status()))
    }else{Delivery::Failed};
    let retry=delivery==Delivery::Retry && attempt<5;
    if retry {
        let delay=30*2_i32.pow((attempt-1) as u32);
        tx.execute("UPDATE uec.community_email_outbox SET next_attempt_at=clock_timestamp()+($2::int*interval '1 second') WHERE id=$1",&[&id,&delay]).await.map_err(|_|())?;
    }else{
        tx.execute("UPDATE uec.community_email_outbox SET finished_at=clock_timestamp(),content=NULL,delivery_outcome=$2 WHERE id=$1",&[&id,&if delivery==Delivery::Accepted {"accepted"}else{"failed"}]).await.map_err(|_|())?;
    }
    tx.commit().await.map_err(|_|())?;
    println!("{}",json!({"event":"community_email_delivery","kind":kind,"outcome":if retry {"retry"}else if delivery==Delivery::Accepted {"accepted"}else{"failed"}}));
    Ok(true)
}

pub(super) async fn run(api: ApiState, config: Config, subscriptions: bool) {
    let Some(pool) = api.community_database.as_ref() else { return; };
    let Ok(http) = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
    else {
        eprintln!("{}", r#"{"event":"community_email_client_unavailable"}"#);
        return;
    };
    loop {
        if let Ok(mut client)=pool.get().await {
            if let Ok(tx)=client.transaction().await {
                if super::subscriptions::maintenance_cleanup(&tx).await.is_ok() { let _=tx.commit().await; }
                else { eprintln!("{}", r#"{"event":"community_subscription_cleanup_unavailable"}"#); }
            }
        }
        let cleaned = match pool.get().await {
            Ok(client) => {
                let outbox=client.execute("DELETE FROM uec.community_email_outbox WHERE expires_at <= now()",&[]).await.is_ok();
                let budgets=client.execute("DELETE FROM uec.community_email_send_budget WHERE starts_on<(clock_timestamp() AT TIME ZONE 'UTC')::date-180",&[]).await.is_ok();
                outbox&&budgets
            },
            Err(_) => false,
        };
        if !cleaned {
            eprintln!("{}", r#"{"event":"community_email_outbox_unavailable"}"#);
        } else {
            for _ in 0..10 {
                match deliver_next(&pool, &http, &config, "https://api.resend.com/emails").await {
                    Ok(true) => tokio::time::sleep(Duration::from_secs(1)).await,
                    Ok(false) => {
                        if subscriptions {
                            match super::subscriptions::deliver_next(&api, &http, &config, "https://api.resend.com/emails").await { Ok(true) => { tokio::time::sleep(Duration::from_secs(1)).await; continue; }, Ok(false) => {}, Err(()) => eprintln!("{}", r#"{"event":"community_subscription_job_unavailable"}"#) }
                        }
                        break;
                    },
                    Err(()) => {
                        eprintln!("{}", r#"{"event":"community_email_job_unavailable"}"#);
                        break;
                    }
                }
            }
        }
        tokio::select! {
            _ = config.wake.notified() => {},
            _ = tokio::time::sleep(Duration::from_secs(15)) => {},
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::community::CommunityConfig;
    use axum::{
        Router,
        body::{Body, to_bytes},
        http::Request,
        routing::post,
    };
    use std::sync::Mutex;
    use tower::ServiceExt;

    #[test]
    fn status_email_only_describes_publicly_trackable_decisions() {
        for status in ["received", "restricted", "removed"] {
            assert!(status_message(status).is_none());
        }
        for status in ["held", "screened", "rejected", "published"] {
            assert!(status_message(status).is_some());
        }
    }

    #[test]
    fn contributor_email_subjects_describe_the_message() {
        assert_eq!(
            contributor_subject("status_update", CONFIRMATION_INTRO),
            "Contribution received"
        );
        assert_eq!(
            contributor_subject("status_update", status_message("screened").unwrap()),
            "Contribution update"
        );
        assert_eq!(
            contributor_subject("reply", CONFIRMATION_INTRO),
            "Reply to your contribution"
        );
    }

    #[tokio::test]
    #[ignore = "requires an owned loopback v0 copy with community migrations through 133"]
    async fn email_intake_reply_and_retry_use_the_restricted_outbox() {
        let dsn = std::env::var("UEC_COMMUNITY_EMAIL_TEST_DATABASE_URL").unwrap();
        assert_eq!(
            reqwest::Url::parse(&dsn).unwrap().host_str(),
            Some("127.0.0.1")
        );
        let mut database = deadpool_postgres::Config::new();
        database.url = Some(dsn);
        let pool = database
            .create_pool(
                Some(deadpool_postgres::Runtime::Tokio1),
                tokio_postgres::NoTls,
            )
            .unwrap();
        let client = pool.get().await.unwrap();
        assert_eq!(
            client
                .query_one("SELECT count(*) FROM uec.community_submissions WHERE status NOT IN ('removed','restricted') OR claim<>'{}'::jsonb", &[])
                .await
                .unwrap()
                .get::<_, i64>(0),
            0
        );
        let token = "synthetic-restricted-operator-token-for-email-proof";
        let mut settings =
            CommunityConfig::local_pilot(false, 30, 7, 14, 1000, 1000, token.into()).unwrap();
        let mail = Config {
            webhook_secret: None,
            api_key: "placeholder-provider-key".into(),
            sender: "sender@example.test".into(),
            reviewer: "review@example.test".into(),
            site_origin: "https://project.example.test".into(),
            wake: Arc::new(Notify::new()),
            unsubscribe_key:"synthetic-unsubscribe-signing-key-not-a-credential".into(),daily_cap:90,monthly_cap:2700,
        };
        settings.email = Some(mail.clone());
        settings.validate_email_schema(Some(&pool)).await.unwrap();
        let app = super::super::routes(settings).with_state(ApiState {
            database: None,
            community_database: Some(pool.clone()),
            dev_preview_token: None,
            dev_test_release_id: None,
            dev_test_release_token: None,
        });
        async fn call(
            app: &Router,
            path: &str,
            body: Option<serde_json::Value>,
            auth: Option<&str>,
        ) -> (StatusCode, serde_json::Value) {
            let mut builder =
                Request::builder()
                    .uri(path)
                    .method(if body.is_some() { "POST" } else { "GET" });
            if let Some(token) = auth {
                builder = builder.header("authorization", format!("Bearer {token}"));
            }
            let body = body.map_or_else(Body::empty, |payload| Body::from(payload.to_string()));
            let response = app
                .clone()
                .oneshot(
                    builder
                        .header("content-type", "application/json")
                        .body(body)
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            (
                status,
                serde_json::from_slice(&to_bytes(response.into_body(), 128 * 1024).await.unwrap())
                    .unwrap(),
            )
        }
        let intake = "/api/community/submissions";
        let (status, no_opt_in) = call(
            &app,
            intake,
            Some(json!({"kind":"facility","label":"Synthetic opted out","claimed_activity":"unclassified","contact_email":"opted-out@example.test","consent":true})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{no_opt_in}");
        let (status, contact) = call(
            &app,
            intake,
            Some(
                json!({"kind":"facility","label":"Synthetic opted in","claimed_activity":"unclassified","consent":true,
            "email_updates":true,"contact_email":"contributor@example.test"}),
            ),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{contact}");
        let id = contact["submission_id"].as_str().unwrap();
        let queue = call(
            &app,
            "/api/private/community/submissions",
            None,
            Some(token),
        )
        .await
        .1;
        let rows = queue["submissions"].as_array().unwrap();
        assert_eq!(
            rows.iter()
                .filter(|row| row["email_reply_available"] == true)
                .count(),
            1
        );
        assert!(!queue.to_string().contains("contributor@example.test"));
        let reply_path = format!("/api/private/community/submissions/{id}/reply");
        let reply_body = json!({"request_id":Uuid::new_v4(),"message":"Synthetic reply"});
        assert_eq!(
            call(&app, &reply_path, Some(reply_body.clone()), None)
                .await
                .0,
            StatusCode::NOT_FOUND
        );
        for _ in 0..2 {
            assert_eq!(
                call(&app, &reply_path, Some(reply_body.clone()), Some(token))
                    .await
                    .0,
                StatusCode::ACCEPTED
            );
        }
        for case in [&contact, &no_opt_in] {
            let path = format!(
                "/api/private/community/submissions/{}/disposition",
                case["submission_id"].as_str().unwrap()
            );
            for _ in 0..2 {
                let context=call(&app,&path.replace("/disposition","/publication"),None,Some(token)).await.1;
                assert_eq!(
                    call(
                        &app,
                        &path,
                        Some(json!({"action":"screen","reason_code":"eligible","expected_review_token":context["review_token"]})),
                        Some(token)
                    )
                    .await
                    .0,
                    StatusCode::OK
                );
            }
        }
        let captured = Arc::new(Mutex::new(Vec::<(String, serde_json::Value)>::new()));
        let inbox = captured.clone();
        let provider = Router::new().route(
            "/emails",
            post(
                move |headers: HeaderMap, Json(body): Json<serde_json::Value>| {
                    let inbox = inbox.clone();
                    async move {
                        let mut calls = inbox.lock().unwrap();
                        calls.push((headers["idempotency-key"].to_str().unwrap().into(), body));
                        if calls.len() == 1 {
                            StatusCode::TOO_MANY_REQUESTS
                        } else {
                            StatusCode::ACCEPTED
                        }
                    }
                },
            ),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/emails", listener.local_addr().unwrap());
        let delivery_server =
            tokio::spawn(async move { axum::serve(listener, provider).await.unwrap() });
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(4))
            .build()
            .unwrap();
        assert!(deliver_next(&pool, &http, &mail, &endpoint).await.unwrap());
        client.execute("UPDATE uec.community_email_outbox SET next_attempt_at=now() WHERE attempts=1 AND finished_at IS NULL",&[]).await.unwrap();
        for _ in 0..5 {
            assert!(deliver_next(&pool, &http, &mail, &endpoint).await.unwrap());
        }
        assert!(!deliver_next(&pool, &http, &mail, &endpoint).await.unwrap());
        delivery_server.abort();
        let calls = captured.lock().unwrap();
        assert_eq!(calls.len(), 6);
        assert_eq!(calls.iter().filter(|(id, _)| *id == calls[0].0).count(), 2);
        assert_eq!(
            calls[1..]
                .iter()
                .filter(|(_, body)| body["to"] == json!(["contributor@example.test"]))
                .count(),
            3
        );
        let receipt_secret = contact["receipt_secret"].as_str().unwrap();
        let tracking_link = format!(
            "{}/#/contribution-status?submission_id={id}&receipt_secret={receipt_secret}",
            mail.site_origin
        );
        let confirmations: Vec<_> = calls[1..]
            .iter()
            .filter(|(_, body)| body["text"].as_str().unwrap().contains(receipt_secret))
            .collect();
        assert_eq!(confirmations.len(), 1);
        assert_eq!(confirmations[0].1["to"], json!(["contributor@example.test"]));
        assert_eq!(confirmations[0].1["subject"], "Contribution received");
        assert!(confirmations[0].1["text"].as_str().unwrap().contains(&tracking_link));
        assert!(calls.iter().all(|(_, body)| body["reply_to"] == "review@example.test"));
        drop(calls);
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE delivery_outcome='accepted'",&[]).await.unwrap().get::<_,i64>(0),5);
        let failure_provider=Router::new().route("/emails",post(|| async {StatusCode::BAD_REQUEST}));
        let listener=tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint=format!("http://{}/emails",listener.local_addr().unwrap());
        let failure_server=tokio::spawn(async move {axum::serve(listener,failure_provider).await.unwrap()});
        assert_eq!(call(&app,&reply_path,Some(json!({"request_id":Uuid::new_v4(),"message":"Synthetic terminal failure proof"})),Some(token)).await.0,StatusCode::ACCEPTED);
        assert!(deliver_next(&pool,&http,&mail,&endpoint).await.unwrap());
        failure_server.abort();
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE delivery_outcome='failed'",&[]).await.unwrap().get::<_,i64>(0),1);
        let (status,health)=call(&app,"/api/private/community/health",None,Some(token)).await;
        assert_eq!(status,StatusCode::OK);assert_eq!(health["email"]["failed"],1);
        assert_eq!(health["email"]["retrying"],0);
        assert_eq!(
            client
                .query_one(
                    "SELECT count(*) FROM uec.community_email_outbox WHERE content IS NOT NULL",
                    &[]
                )
                .await
                .unwrap()
                .get::<_, i64>(0),
            0
        );
        // Atomic approval is retry-safe all the way through the enabled outbox.
        let (status,case)=call(&app,intake,Some(json!({"kind":"facility","label":"Synthetic approval retry","claimed_activity":"unclassified","description":"Synthetic local retry proof.","publication_consent":true,"consent":true,"email_updates":true,"contact_email":"approval@example.test"})),None).await;
        assert_eq!(status,StatusCode::CREATED);
        let submission=case["submission_id"].as_str().unwrap();
        let context=call(&app,&format!("/api/private/community/submissions/{submission}/publication"),None,Some(token)).await.1;
        let approval=json!({"request_id":Uuid::new_v4(),"expected_review_token":context["review_token"],"privacy_checked":true,"public_posting_approved":true,"title":"Synthetic retry","body":"Synthetic approved retry text.","facility_name":"Synthetic retry facility","source_urls":[],"review_outcome":"inconclusive","review_summary":"Synthetic email duplication proof."});
        let path=format!("/api/private/community/submissions/{submission}/publish");
        let first=call(&app,&path,Some(approval.clone()),Some(token)).await;
        assert_eq!(first.0,StatusCode::OK);
        let jobs=client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE submission_id=$1::text::uuid",&[&submission]).await.unwrap().get::<_,i64>(0);
        assert_eq!(jobs,3);
        assert_eq!(call(&app,&path,Some(approval),Some(token)).await,first);
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE submission_id=$1::text::uuid",&[&submission]).await.unwrap().get::<_,i64>(0),jobs);

        // Exhaustion must defer intact jobs without calling the provider or
        // burning delivery retries. Exercise both independently enforced periods.
        let used_day:i64=client.query_one("SELECT attempts FROM uec.community_email_send_budget WHERE period='day' AND starts_on=(now() AT TIME ZONE 'UTC')::date",&[]).await.unwrap().get(0);
        let used_month:i64=client.query_one("SELECT attempts FROM uec.community_email_send_budget WHERE period='month' AND starts_on=date_trunc('month',now() AT TIME ZONE 'UTC')::date",&[]).await.unwrap().get(0);
        assert!(used_day>0);let mut limited=mail.clone();limited.daily_cap=used_day;
        assert!(deliver_next(&pool,&http,&limited,&endpoint).await.unwrap());
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE submission_id=$1::text::uuid AND finished_at IS NULL AND attempts=0 AND next_attempt_at>now()",&[&submission]).await.unwrap().get::<_,i64>(0),1);
        client.execute("UPDATE uec.community_email_outbox SET next_attempt_at=now() WHERE submission_id=$1::text::uuid AND kind='status_update'",&[&submission]).await.unwrap();
        limited.daily_cap=90;limited.monthly_cap=used_month;
        assert!(deliver_next(&pool,&http,&limited,&endpoint).await.unwrap());
        assert!(client.query_one("SELECT EXISTS(SELECT 1 FROM uec.community_email_outbox WHERE submission_id=$1::text::uuid AND kind='status_update' AND next_attempt_at=(date_trunc('month',now() AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC')",&[&submission]).await.unwrap().get::<_,bool>(0));
        let identity=Uuid::parse_str(submission).unwrap();let secret=mail.unsubscribe_token(identity);
        assert_eq!(call(&app,"/api/community/email/unsubscribe",Some(json!({"submission_id":identity,"token":"0".repeat(64)})),None).await.0,StatusCode::NOT_FOUND);
        for _ in 0..2 {assert_eq!(call(&app,"/api/community/email/unsubscribe",Some(json!({"submission_id":identity,"token":secret})),None).await.0,StatusCode::OK);}
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1",&[&identity]).await.unwrap().get::<_,i64>(0),0);
        assert_eq!(client.query_one("SELECT count(*) FROM uec.community_email_outbox WHERE submission_id=$1 AND contact_submission_id IS NOT NULL",&[&identity]).await.unwrap().get::<_,i64>(0),0);
        assert!(client.query_one("SELECT status='published' AND claim<>'{}'::jsonb FROM uec.community_submissions WHERE submission_id=$1",&[&identity]).await.unwrap().get::<_,bool>(0));
        assert_eq!(call(&app,"/api/community/status",Some(json!({"submission_id":identity,"receipt_secret":case["receipt_secret"]})),None).await.0,StatusCode::OK);
        assert!(captured.lock().unwrap().iter().filter(|(_,body)|body["to"]==json!(["contributor@example.test"])).all(|(_,body)|body["text"].as_str().unwrap().contains("/#/email-preferences?")));
        // Simulate a worker dying after its durable reservation, before send.
        // A later quota delay must never renew that provider retry deadline.
        let crash_job=Uuid::new_v4();
        client.execute("UPDATE uec.community_email_outbox SET next_attempt_at=now()+interval '2 days' WHERE finished_at IS NULL",&[]).await.unwrap();
        client.execute("INSERT INTO uec.community_email_outbox(id,submission_id,kind,budget_defer_allowed) VALUES($1,$2,'reviewer_alert',true)",&[&crash_job,&identity]).await.unwrap();
        match reserve_next(&pool,&mail).await.unwrap(){Reserved::Ready{id,attempt}=>{assert_eq!(id,crash_job);assert_eq!(attempt,1);},_=>panic!("Expected one durable reservation")}
        let deadline:chrono::DateTime<chrono::Utc>=client.query_one("SELECT expires_at FROM uec.community_email_outbox WHERE id=$1",&[&crash_job]).await.unwrap().get(0);
        let consumed:i64=client.query_one("SELECT attempts FROM uec.community_email_send_budget WHERE period='day' AND starts_on=(now() AT TIME ZONE 'UTC')::date",&[]).await.unwrap().get(0);
        client.execute("UPDATE uec.community_email_outbox SET next_attempt_at=now() WHERE id=$1",&[&crash_job]).await.unwrap();
        limited.daily_cap=consumed;limited.monthly_cap=2700;
        assert!(deliver_next(&pool,&http,&limited,&endpoint).await.unwrap());
        let row=client.query_one("SELECT attempts,expires_at FROM uec.community_email_outbox WHERE id=$1",&[&crash_job]).await.unwrap();assert_eq!(row.get::<_,i32>(0),1);assert_eq!(row.get::<_,chrono::DateTime<chrono::Utc>>(1),deadline);
        let legacy=Uuid::new_v4();client.execute("INSERT INTO uec.community_email_outbox(id,submission_id,kind,expires_at) VALUES($1,$2,'reviewer_alert',now()+interval '1 hour')",&[&legacy,&identity]).await.unwrap();
        assert!(deliver_next(&pool,&http,&limited,&endpoint).await.unwrap());
        assert!(client.query_one("SELECT NOT budget_defer_allowed AND expires_at<now()+interval '2 hours' AND attempts=0 FROM uec.community_email_outbox WHERE id=$1",&[&legacy]).await.unwrap().get::<_,bool>(0));
    }
}
