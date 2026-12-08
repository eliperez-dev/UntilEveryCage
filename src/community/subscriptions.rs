//! Explicit, mailbox-confirmed follows. Subscriber data never enters public DTOs.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use deadpool_postgres::Transaction;
use hmac::{Hmac, KeyInit, Mac};

const LOCALES: &[&str] = &[
    "en", "es", "fr", "de", "it", "nl", "pl", "da", "pt", "pt-PT", "zh-Hans",
];
pub(super) fn valid_locale(locale: &str) -> bool {
    LOCALES.contains(&locale)
}

pub(super) fn routes() -> Router<ApiState> {
    Router::new()
        .route("/api/community/subscriptions/confirm", post(confirm))
        .route(
            "/api/community/subscriptions/unsubscribe",
            post(unsubscribe),
        )
        .route("/api/community/subscriptions", post(subscribe))
        .route(
            "/api/community/email/events",
            post(webhook).layer(DefaultBodyLimit::max(32 * 1024)),
        )
}

pub(super) async fn validate_schema(
    client: &deadpool_postgres::Client,
) -> Result<(), &'static str> {
    client.query("SELECT s.id,s.consent_version,e.seq,m.message,w.event_id FROM uec.community_thread_subscriptions s CROSS JOIN uec.community_thread_events e CROSS JOIN uec.community_thread_mail m CROSS JOIN uec.community_thread_webhooks w LIMIT 0", &[]).await.map_err(|_|"community_subscription_migration_missing")?;
    let ok: bool = client.query_one("SELECT bool_and(has_table_privilege(t,p)) AND has_sequence_privilege('uec.community_thread_events_seq_seq','USAGE') FROM unnest(ARRAY['uec.community_thread_subscriptions','uec.community_thread_events','uec.community_thread_mail','uec.community_thread_webhooks']) names(t) CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) perms(p)", &[]).await.map_err(|_|"community_subscription_permissions")?.get(0);
    if !ok {
        return Err("community_subscription_permissions");
    }
    Ok(())
}

pub(super) async fn cleanup(tx: &Transaction<'_>) -> Result<(), tokio_postgres::Error> {
    tx.execute(
        "DELETE FROM uec.community_thread_subscriptions WHERE expires_at<=now()",
        &[],
    )
    .await?;
    tx.execute("DELETE FROM uec.community_thread_mail WHERE expires_at<=now() OR finished_at<now()-interval '7 days'",&[]).await?;
    tx.execute(
        "DELETE FROM uec.community_thread_events WHERE created_at<now()-interval '7 days'",
        &[],
    )
    .await?;
    tx.execute(
        "DELETE FROM uec.community_thread_webhooks WHERE received_at<now()-interval '7 days'",
        &[],
    )
    .await?;
    Ok(())
}

// Pausing new follows must not disable expiry of existing private subscriptions.
pub(super) async fn maintenance_cleanup(tx: &Transaction<'_>) -> Result<(), tokio_postgres::Error> {
    let available: bool = tx.query_one("SELECT COALESCE(has_table_privilege(to_regclass('uec.community_thread_subscriptions'),'DELETE'),false)", &[]).await?.get(0);
    if available {
        cleanup(tx).await?;
    }
    Ok(())
}

pub(super) async fn enroll(
    tx: &Transaction<'_>,
    origin: Uuid,
    thread: Option<Uuid>,
    email: &str,
    locale: &str,
) -> Result<bool, tokio_postgres::Error> {
    tx.query_one("SELECT pg_advisory_xact_lock(773624111)", &[])
        .await?;
    cleanup(tx).await?;
    let counts=tx.query_one("SELECT count(*),count(*) FILTER(WHERE lower(email)=lower($1) AND created_at>now()-interval '1 day') FROM uec.community_thread_subscriptions",&[&email]).await?;
    if counts.get::<_, i64>(0) >= 10000 || counts.get::<_, i64>(1) >= 3 {
        return Ok(false);
    }
    let id = Uuid::new_v4();
    let added=tx.execute("INSERT INTO uec.community_thread_subscriptions(id,origin_submission_id,thread_id,email,locale,consent_version) VALUES($1,$2,$3,$4,$5,'until-opt-out-v1') ON CONFLICT(origin_submission_id) DO NOTHING",&[&id,&origin,&thread,&email,&locale]).await?;
    if added > 0 {
        tx.execute("INSERT INTO uec.community_thread_mail(id,subscription_id,kind) VALUES($1,$2,'confirmation')",&[&Uuid::new_v4(),&id]).await?;
    }
    Ok(true)
}

pub(super) async fn published(
    tx: &Transaction<'_>,
    submission: Uuid,
    contribution: Uuid,
    parent: Option<Uuid>,
    version: i32,
) -> Result<(), tokio_postgres::Error> {
    if parent.is_none() {
        tx.execute("UPDATE uec.community_thread_subscriptions SET thread_id=$2 WHERE origin_submission_id=$1 AND thread_id IS NULL",&[&submission,&contribution]).await?;
    }
    if let Some(thread) = parent.filter(|_| version == 1) {
        // Sequence allocation must follow commit order within a thread. Without
        // this lock, a later commit could advance a follower past an earlier
        // reply whose transaction was still open during digest materialization.
        tx.query_one(
            "SELECT pg_advisory_xact_lock(hashtextextended($1::text,773624113))",
            &[&thread.to_string()],
        )
        .await?;
        tx.execute("INSERT INTO uec.community_thread_events(reply_id,thread_id) VALUES($1,$2) ON CONFLICT(reply_id) DO NOTHING",&[&contribution,&thread]).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Capability {
    subscription_id: Uuid,
    token: String,
}
fn authorized(config: &email::Config, input: &Capability, purpose: &str) -> bool {
    input.token.len() == 64
        && constant_time_eq(
            input.token.as_bytes(),
            config
                .subscription_token(purpose, input.subscription_id)
                .as_bytes(),
        )
}
async fn eligible(api: &ApiState, tx: &Transaction<'_>, thread: Uuid) -> Result<bool, ()> {
    let row = tx
        .query_opt(publications::ELIGIBLE_ROOT, &[&thread])
        .await
        .map_err(|_| ())?;
    match row {
        Some(row) => references::available(api, row.get(1), row.get(2)).await,
        None => Ok(false),
    }
}

async fn confirm(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    body: Result<Json<Capability>, JsonRejection>,
) -> Response {
    let Some(config) = cs
        .config
        .email
        .as_ref()
        .filter(|_| cs.config.subscriptions_enabled)
    else {
        return disabled();
    };
    let Ok(Json(input)) = body else {
        return bad("invalid confirmation");
    };
    if !authorized(config, &input, "confirm") {
        return receipt_not_found();
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    // Intake/publication and confirmation use origin -> subscription lock order.
    let origin=tx.query_opt("SELECT s.submission_id FROM uec.community_submissions s JOIN uec.community_thread_subscriptions f ON f.origin_submission_id=s.submission_id WHERE f.id=$1 AND s.status NOT IN ('restricted','removed') FOR UPDATE OF s",&[&input.subscription_id]).await;
    if !matches!(origin, Ok(Some(_))) {
        return receipt_not_found();
    }
    if tx
        .query_one("SELECT pg_advisory_xact_lock(773624111)", &[])
        .await
        .is_err()
    {
        return unavailable();
    }
    let row=tx.query_opt("SELECT thread_id,email,confirmed_at FROM uec.community_thread_subscriptions WHERE id=$1 AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE",&[&input.subscription_id]).await;
    let Ok(Some(row)) = row else {
        return receipt_not_found();
    };
    if row.get::<_, Option<chrono::DateTime<Utc>>>(2).is_none() {
        let thread: Option<Uuid> = row.get(0);
        let email: String = row.get(1);
        if tx.execute("DELETE FROM uec.community_thread_subscriptions WHERE id<>$1 AND thread_id=$2 AND lower(email)=lower($3)",&[&input.subscription_id,&thread,&email]).await.is_err()
            || tx.execute("UPDATE uec.community_thread_subscriptions s SET confirmed_at=now(),expires_at=CASE WHEN s.consent_version='until-opt-out-v1' THEN NULL ELSE now()+interval '180 days' END,last_event_seq=(SELECT COALESCE(max(e.seq),0) FROM uec.community_thread_events e WHERE e.thread_id=s.thread_id) WHERE s.id=$1",&[&input.subscription_id]).await.is_err()
            || tx.execute("DELETE FROM uec.community_thread_mail WHERE subscription_id=$1 AND kind='confirmation'",&[&input.subscription_id]).await.is_err() { return unavailable(); }
    }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    Json(json!({"confirmed":true})).into_response()
}

async fn unsubscribe(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    body: Result<Json<Capability>, JsonRejection>,
) -> Response {
    let Some(config) = cs.config.email.as_ref().filter(|_| cs.config.enabled) else {
        return disabled();
    };
    let Ok(Json(input)) = body else {
        return bad("invalid preference");
    };
    if !authorized(config, &input, "unsubscribe") {
        return receipt_not_found();
    }
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    if client
        .execute(
            "DELETE FROM uec.community_thread_subscriptions WHERE id=$1",
            &[&input.subscription_id],
        )
        .await
        .is_err()
    {
        return unavailable();
    }
    Json(json!({"unsubscribed":true})).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Subscribe {
    submission_id: Uuid,
    receipt_secret: String,
    locale: Option<String>,
}
// A retained private receipt allows confirmation to be requested again, without an account.
async fn subscribe(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    body: Result<Json<Subscribe>, JsonRejection>,
) -> Response {
    let Some(config) = cs
        .config
        .email
        .as_ref()
        .filter(|_| cs.config.subscriptions_enabled)
    else {
        return disabled();
    };
    let Ok(Json(input)) = body else {
        return bad("invalid subscription");
    };
    if input.receipt_secret.len() > 80 || !valid_locale(input.locale.as_deref().unwrap_or("en")) {
        return receipt_not_found();
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    let row=tx.query_opt("SELECT s.claim::text,c.email FROM uec.community_submissions s JOIN uec.community_submission_contacts c USING(submission_id) WHERE s.submission_id=$1 AND s.receipt_secret_sha256=$2 AND s.receipt_expires_at>now() AND (c.expires_at IS NULL OR c.expires_at>now()) AND c.email_updates AND s.status NOT IN ('restricted','removed') FOR UPDATE OF s",&[&input.submission_id,&digest(input.receipt_secret.as_bytes())]).await;
    let Ok(Some(row)) = row else {
        return receipt_not_found();
    };
    let claim: Value = serde_json::from_str(&row.get::<_, String>(0)).unwrap_or(Value::Null);
    if claim["publication_consent"] != true
        || !matches!(
            claim["kind"].as_str(),
            Some("general" | "facility" | "evidence" | "reply")
        )
    {
        return receipt_not_found();
    }
    // Do not invalidate a currently active subscription or repeatedly send a pending link.
    let existing=tx.query_opt("SELECT confirmed_at IS NOT NULL FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1 AND (expires_at IS NULL OR expires_at>now())",&[&input.submission_id]).await;
    match existing {
        Ok(Some(_)) => return Json(json!({"accepted":true})).into_response(),
        Ok(None) => {}
        Err(_) => return unavailable(),
    }
    let parent = claim["parent_contribution_id"]
        .as_str()
        .and_then(|s| Uuid::parse_str(s).ok());
    let thread = if parent.is_some() {
        parent
    } else {
        tx.query_opt(
            "SELECT contribution_id FROM uec.community_contributions WHERE submission_id=$1",
            &[&input.submission_id],
        )
        .await
        .ok()
        .flatten()
        .map(|r| r.get(0))
    };
    match enroll(
        &tx,
        input.submission_id,
        thread,
        &row.get::<_, String>(1),
        input.locale.as_deref().unwrap_or("en"),
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => return StatusCode::TOO_MANY_REQUESTS.into_response(),
        Err(_) => return unavailable(),
    }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    config.wake_worker();
    Json(json!({"accepted":true})).into_response()
}

async fn prepare(tx: &Transaction<'_>) -> Result<(), tokio_postgres::Error> {
    // Fan-out is bounded and off the moderation request path. One pending digest per follower.
    let rows=tx.query("SELECT s.id,s.last_event_seq,max(e.seq) FROM uec.community_thread_subscriptions s JOIN uec.community_thread_events e ON e.thread_id=s.thread_id AND e.seq>s.last_event_seq WHERE s.confirmed_at IS NOT NULL AND (s.expires_at IS NULL OR s.expires_at>now()) AND NOT EXISTS(SELECT 1 FROM uec.community_thread_mail m WHERE m.subscription_id=s.id AND m.kind='digest' AND m.finished_at IS NULL) GROUP BY s.id HAVING min(e.created_at)<=now()-interval '10 minutes' ORDER BY min(e.created_at),s.id LIMIT 100",&[]).await?;
    for row in rows {
        let sub: Uuid = row.get(0);
        let after: i64 = row.get(1);
        let through: i64 = row.get(2);
        let added=tx.execute("INSERT INTO uec.community_thread_mail(id,subscription_id,kind,after_seq,through_seq) VALUES($1,$2,'digest',$3,$4) ON CONFLICT DO NOTHING",&[&Uuid::new_v4(),&sub,&after,&through]).await?;
        if added > 0 {
            tx.execute("UPDATE uec.community_thread_subscriptions SET last_event_seq=GREATEST(last_event_seq,$2) WHERE id=$1",&[&sub,&through]).await?;
        }
    }
    Ok(())
}

fn text(locale: &str, key: &str) -> String {
    static MESSAGES: once_cell::sync::Lazy<Value> = once_cell::sync::Lazy::new(|| {
        serde_json::from_str(include_str!("subscription_messages.json"))
            .expect("checked subscription messages")
    });
    MESSAGES[locale][key]
        .as_str()
        .or_else(|| MESSAGES["en"][key].as_str())
        .unwrap_or("")
        .to_owned()
}
fn message(
    config: &email::Config,
    sub: Uuid,
    thread: Option<Uuid>,
    address: &str,
    locale: &str,
    confirmation: bool,
) -> Value {
    let action = if confirmation {
        "confirm"
    } else {
        "unsubscribe"
    };
    let link = format!(
        "{}/?lang={locale}#/email-preferences?subscription_id={sub}&action={action}&token={}",
        config.site_origin(),
        config.subscription_token(action, sub)
    );
    let stop = format!(
        "{}/?lang={locale}#/email-preferences?subscription_id={sub}&action=unsubscribe&token={}",
        config.site_origin(),
        config.subscription_token("unsubscribe", sub)
    );
    let (subject, body) = if confirmation {
        (
            text(locale, "confirm_subject"),
            format!("{}\n\n{link}", text(locale, "confirm_body")),
        )
    } else {
        (
            text(locale, "digest_subject"),
            format!(
                "{}\n\n{}/?lang={locale}#/community/contributions/{}",
                text(locale, "digest_body"),
                config.site_origin(),
                thread.unwrap()
            ),
        )
    };
    config.message(
        address,
        &subject,
        &format!("{body}\n\n{}: {stop}", text(locale, "stop")),
    )
}

pub(super) async fn deliver_next(
    api: &ApiState,
    http: &reqwest::Client,
    config: &email::Config,
    endpoint: &str,
) -> Result<bool, ()> {
    let mut client = pool(api).await.map_err(|_| ())?;
    let tx = client.transaction().await.map_err(|_| ())?;
    // Serialize queue materialization; the SQL uniqueness guard also survives restarts.
    tx.query_one("SELECT pg_advisory_xact_lock(773624112)", &[])
        .await
        .map_err(|_| ())?;
    prepare(&tx).await.map_err(|_| ())?;
    let row=tx.query_opt("SELECT m.id,m.subscription_id,m.attempts,m.kind,s.thread_id,s.email,s.locale,m.message::text FROM uec.community_thread_mail m JOIN uec.community_thread_subscriptions s ON s.id=m.subscription_id WHERE m.finished_at IS NULL AND m.attempts<5 AND m.next_attempt_at<=clock_timestamp() AND m.expires_at>clock_timestamp() AND (s.expires_at IS NULL OR s.expires_at>clock_timestamp()) ORDER BY (m.kind='digest'),m.next_attempt_at,m.id LIMIT 1 FOR UPDATE OF m SKIP LOCKED",&[]).await.map_err(|_|())?;
    let Some(row) = row else {
        tx.commit().await.map_err(|_| ())?;
        return Ok(false);
    };
    let id: Uuid = row.get(0);
    let sub: Uuid = row.get(1);
    let attempt: i32 = row.get::<_, i32>(2) + 1;
    if let Some(next) = email::reserve_budget(&tx, config).await? {
        tx.execute("UPDATE uec.community_thread_mail SET next_attempt_at=$2,expires_at=CASE WHEN attempts=0 THEN GREATEST(expires_at,$2::timestamptz+interval '1 day') ELSE expires_at END WHERE id=$1",&[&id,&next]).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        return Ok(true);
    }
    let payload: Value = match row.get::<_, Option<String>>(7) {
        Some(stored) => serde_json::from_str(&stored).map_err(|_| ())?,
        None => message(
            config,
            sub,
            row.get(4),
            &row.get::<_, String>(5),
            &row.get::<_, String>(6),
            row.get::<_, String>(3) == "confirmation",
        ),
    };
    tx.execute("UPDATE uec.community_thread_mail SET attempts=$2,message=$3::text::jsonb,next_attempt_at=clock_timestamp()+interval '30 seconds',expires_at=LEAST(expires_at,clock_timestamp()+interval '24 hours') WHERE id=$1",&[&id,&attempt,&payload.to_string()]).await.map_err(|_|())?;
    tx.commit().await.map_err(|_| ())?;
    let tx = client.transaction().await.map_err(|_| ())?;
    let row=tx.query_opt("SELECT origin_submission_id,thread_id FROM uec.community_thread_subscriptions WHERE id=$1",&[&sub]).await.map_err(|_|())?;
    let Some(row) = row else { return Ok(true) };
    let origin: Uuid = row.get(0);
    let thread: Option<Uuid> = row.get(1);
    let kind = tx
        .query_opt(
            "SELECT kind FROM uec.community_thread_mail WHERE id=$1",
            &[&id],
        )
        .await
        .map_err(|_| ())?;
    let Some(kind) = kind else { return Ok(true) };
    let confirmation = kind.get::<_, String>(0) == "confirmation";
    let origin_ok = if confirmation {
        tx.query_opt("SELECT 1 FROM uec.community_submissions WHERE submission_id=$1 AND status NOT IN ('restricted','removed') AND claim<>'{}'::jsonb FOR SHARE",&[&origin]).await.map_err(|_|())?.is_some()
    } else {
        true
    };
    let root_ok = match thread {
        Some(thread) => eligible(api, &tx, thread).await?,
        None => confirmation,
    };
    let row=tx.query_opt("SELECT s.email,s.locale,s.confirmed_at,m.message::text,m.after_seq,m.through_seq FROM uec.community_thread_subscriptions s JOIN uec.community_thread_mail m ON m.subscription_id=s.id WHERE s.id=$1 AND m.id=$2 AND m.attempts=$3 AND m.finished_at IS NULL AND m.expires_at>clock_timestamp() AND (s.expires_at IS NULL OR s.expires_at>clock_timestamp()) FOR UPDATE OF s,m",&[&sub,&id,&attempt]).await.map_err(|_|())?;
    let Some(row) = row else { return Ok(true) };
    let confirmed = row.get::<_, Option<chrono::DateTime<Utc>>>(2).is_some();
    let replies_ok = if confirmation {
        true
    } else {
        tx.query_one("SELECT EXISTS(SELECT 1 FROM uec.community_thread_events e WHERE e.thread_id=$1 AND e.seq>$2 AND e.seq<=$3 AND uec.community_contribution_retained(e.reply_id))",&[&thread,&row.get::<_,i64>(4),&row.get::<_,i64>(5)]).await.map_err(|_|())?.get::<_,bool>(0)
    };
    if !origin_ok || !root_ok || !replies_ok || confirmed == confirmation {
        tx.execute("UPDATE uec.community_thread_mail SET finished_at=clock_timestamp(),outcome='cancelled',message=NULL WHERE id=$1",&[&id]).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        return Ok(true);
    }
    let payload = match row.get::<_, Option<String>>(3) {
        Some(stored) => serde_json::from_str(&stored).map_err(|_| ())?,
        None => message(
            config,
            sub,
            thread,
            &row.get::<_, String>(0),
            &row.get::<_, String>(1),
            confirmation,
        ),
    };
    // The reservation above already committed this immutable payload.
    // Payload and recipient locks are deliberately retained during the bounded send,
    // matching existing unsubscribe/removal guarantees. A reservation survived above.
    let delivery = config.send(http, endpoint, id, &payload).await;
    let accepted = delivery.as_ref().is_ok_and(|s| s.is_success());
    let retry = attempt < 5
        && delivery
            .as_ref()
            .map_or(true, |s| s.is_server_error() || s.as_u16() == 429);
    if retry {
        tx.execute("UPDATE uec.community_thread_mail SET next_attempt_at=clock_timestamp()+($2::int*interval '1 second') WHERE id=$1",&[&id,&(30*2_i32.pow((attempt-1) as u32))]).await.map_err(|_|())?;
    } else {
        tx.execute("UPDATE uec.community_thread_mail SET finished_at=clock_timestamp(),outcome=$2,message=NULL WHERE id=$1",&[&id,&if accepted{"accepted"}else{"failed"}]).await.map_err(|_|())?;
    }
    tx.commit().await.map_err(|_| ())?;
    Ok(true)
}

async fn webhook(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let Some(secret) = cs
        .config
        .email
        .as_ref()
        .filter(|_| cs.config.enabled)
        .and_then(|c| c.webhook_secret.as_deref())
    else {
        return disabled();
    };
    let id = headers
        .get("svix-id")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let timestamp = headers
        .get("svix-timestamp")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let signature = headers
        .get("svix-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !verify_webhook(
        secret,
        id,
        timestamp,
        signature,
        &body,
        Utc::now().timestamp(),
    ) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Ok(value) = serde_json::from_slice::<Value>(&body) else {
        return bad("invalid email event");
    };
    if !matches!(
        value["type"].as_str(),
        Some("email.bounced" | "email.complained" | "email.suppressed")
    ) {
        return StatusCode::OK.into_response();
    }
    let addresses = value["data"]["to"]
        .as_array()
        .filter(|v| v.len() <= 50)
        .map(|v| {
            v.iter()
                .filter_map(Value::as_str)
                .filter(|v| valid_email(v))
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    match tx
        .execute(
            "INSERT INTO uec.community_thread_webhooks(event_id) VALUES($1) ON CONFLICT DO NOTHING",
            &[&id],
        )
        .await
    {
        Ok(0) => return StatusCode::OK.into_response(),
        Ok(_) => {}
        Err(_) => return unavailable(),
    }
    for address in addresses {
        // Status and reply-follow permissions are independent, but neither
        // authorizes sending to a mailbox that has complained or is suppressed.
        // Match the status sender's submission -> contact lock order.
        if tx.query("SELECT s.submission_id FROM uec.community_submissions s JOIN uec.community_submission_contacts c USING(submission_id) WHERE lower(c.email)=lower($1) ORDER BY s.submission_id FOR UPDATE OF s", &[&address]).await.is_err()
            || tx.execute("DELETE FROM uec.community_submission_contacts WHERE lower(email)=lower($1)", &[&address]).await.is_err() {
            return unavailable();
        }
        if tx
            .execute(
                "DELETE FROM uec.community_thread_subscriptions WHERE lower(email)=lower($1)",
                &[&address],
            )
            .await
            .is_err()
        {
            return unavailable();
        }
    }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    StatusCode::OK.into_response()
}
fn verify_webhook(
    secret: &str,
    id: &str,
    timestamp: &str,
    signature: &str,
    body: &[u8],
    now: i64,
) -> bool {
    if id.is_empty() || id.len() > 128 || signature.len() > 2048 {
        return false;
    }
    let Ok(time) = timestamp.parse::<i64>() else {
        return false;
    };
    if now.abs_diff(time) > 300 {
        return false;
    }
    let Ok(key) = STANDARD.decode(secret.strip_prefix("whsec_").unwrap_or(secret)) else {
        return false;
    };
    if key.len() < 16 {
        return false;
    }
    let Ok(mut mac) = Hmac::<sha2_mac::Sha256>::new_from_slice(&key) else {
        return false;
    };
    mac.update(format!("{id}.{timestamp}.").as_bytes());
    mac.update(body);
    let expected = mac.finalize().into_bytes();
    signature
        .split_whitespace()
        .filter_map(|s| s.strip_prefix("v1,"))
        .filter_map(|s| STANDARD.decode(s).ok())
        .any(|s| constant_time_eq(&s, &expected))
}
pub(super) fn valid_webhook_secret(secret: &str) -> bool {
    STANDARD
        .decode(secret.strip_prefix("whsec_").unwrap_or(secret))
        .is_ok_and(|key| key.len() >= 16 && key.len() <= 128)
}

#[cfg(test)]
mod tests;
