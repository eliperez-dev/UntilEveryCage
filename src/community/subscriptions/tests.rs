use super::*;
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, AtomicU16, Ordering},
};
use tower::ServiceExt;

#[test]
fn webhook_signatures_bind_the_raw_body_time_and_event_id() {
    let config = email::Config::subscription_test_config();
    let secret = config.webhook_secret.as_deref().unwrap();
    let key = STANDARD
        .decode(secret.trim_start_matches("whsec_"))
        .unwrap();
    let body = br#"{"type":"email.bounced","data":{"to":["synthetic@example.test"]}}"#;
    let mut mac = Hmac::<sha2_mac::Sha256>::new_from_slice(&key).unwrap();
    mac.update(b"evt-test.1000.");
    mac.update(body);
    let signature = format!("v1,{}", STANDARD.encode(mac.finalize().into_bytes()));
    assert!(verify_webhook(
        secret, "evt-test", "1000", &signature, body, 1000
    ));
    assert!(!verify_webhook(
        secret,
        "evt-other",
        "1000",
        &signature,
        body,
        1000
    ));
    assert!(!verify_webhook(
        secret, "evt-test", "1000", &signature, b"changed", 1000
    ));
    assert!(!verify_webhook(
        secret, "evt-test", "1000", &signature, body, 1301
    ));
    assert!(!verify_webhook(
        secret,
        "evt-test",
        "1000",
        "v1,invalid",
        body,
        1000
    ));
}
#[test]
fn capabilities_are_separate_and_localized_messages_are_complete() {
    let config = email::Config::subscription_test_config();
    let id = Uuid::new_v4();
    assert!(
        config.subscription_token("confirm", id) != config.subscription_token("unsubscribe", id)
    );
    for locale in LOCALES {
        for key in [
            "confirm_subject",
            "confirm_body",
            "digest_subject",
            "digest_body",
            "stop",
        ] {
            assert!(!text(locale, key).is_empty());
        }
    }
    for input in [
        json!({"kind":"general","description":"Synthetic","publication_consent":true,"consent":true,"thread_updates":true}),
        json!({"kind":"privacy_removal","description":"Synthetic","consent":true,"thread_updates":true,"email_updates":true,"contact_email":"synthetic@example.test"}),
        json!({"kind":"general","title":"Synthetic","description":"Synthetic","consent":true,"email_consent_version":"until-opt-out-v1"}),
        json!({"kind":"general","title":"Synthetic","description":"Synthetic","consent":true,"email_updates":true,"contact_email":"synthetic@example.test","email_consent_version":"unknown"}),
    ] {
        let input: SubmissionInput = serde_json::from_value(input).unwrap();
        assert!(validate(&input).is_err());
    }
    let input:SubmissionInput=serde_json::from_value(json!({"kind":"general","title":"Synthetic","description":"Synthetic","publication_consent":true,"consent":true,"thread_updates":true,"email_updates":true,"email_consent_version":"until-opt-out-v1","email_locale":"es","contact_email":"synthetic@example.test"})).unwrap();
    assert!(validate(&input).is_ok());
    let claim = restricted_claim(&input).unwrap();
    for key in [
        "email_locale",
        "contact_email",
        "thread_updates",
        "email_updates",
        "email_consent_version",
    ] {
        assert!(claim.get(key).is_none());
    }
}

async fn call(
    app: &Router,
    path: &str,
    body: Option<Value>,
    token: Option<&str>,
) -> (StatusCode, Value) {
    let mut req = Request::builder()
        .uri(path)
        .method(if body.is_some() { "POST" } else { "GET" });
    if let Some(token) = token {
        req = req.header("authorization", format!("Bearer {token}"));
    }
    let response = app
        .clone()
        .oneshot(
            req.header("content-type", "application/json")
                .body(Body::from(body.map(|v| v.to_string()).unwrap_or_default()))
                .unwrap(),
        )
        .await
        .unwrap();
    let code = response.status();
    let bytes = to_bytes(response.into_body(), 100000).await.unwrap();
    (code, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}
async fn create(app: &Router, extra: Value) -> (Uuid, Value) {
    let mut body = json!({"kind":"general","title":"Synthetic subscription thread","description":"Synthetic public discussion","consent":true,"publication_consent":true});
    for (k, v) in extra.as_object().unwrap() {
        body[k] = v.clone();
    }
    if body["kind"] == "reply" {
        body.as_object_mut().unwrap().remove("title");
    }
    let (code, reply) = call(app, "/api/community/submissions", Some(body), None).await;
    assert!(code == StatusCode::CREATED, "synthetic intake failed");
    (
        Uuid::parse_str(reply["submission_id"].as_str().unwrap()).unwrap(),
        reply,
    )
}
async fn publish(
    app: &Router,
    pool: &deadpool_postgres::Pool,
    id: Uuid,
    token: &str,
    general: bool,
) -> Uuid {
    let mut client = pool.get().await.unwrap();
    let tx = client.transaction().await.unwrap();
    let reviewed = revisions::current_token(&tx, id).await.unwrap();
    tx.commit().await.unwrap();
    let (code,reply)=call(app,&format!("/api/private/community/submissions/{id}/publish"),Some(json!({"request_id":Uuid::new_v4(),"expected_review_token":reviewed,"privacy_checked":true,"public_posting_approved":true,"title":"Synthetic approved title","body":"Synthetic approved reply text","source_urls":[],"review_outcome":if general{"not_applicable"}else{"inconclusive"},"review_summary":"Synthetic scoped review"})),Some(token)).await;
    assert!(code == StatusCode::OK, "synthetic publication failed");
    Uuid::parse_str(reply["contribution_id"].as_str().unwrap()).unwrap()
}
async fn confirm_follow(app: &Router, config: &email::Config, id: Uuid) -> StatusCode {
    call(
        app,
        "/api/community/subscriptions/confirm",
        Some(json!({"subscription_id":id,"token":config.subscription_token("confirm",id)})),
        None,
    )
    .await
    .0
}
async fn dispose(
    app: &Router,
    pool: &deadpool_postgres::Pool,
    id: Uuid,
    token: &str,
    action: &str,
) -> StatusCode {
    let mut client = pool.get().await.unwrap();
    let tx = client.transaction().await.unwrap();
    let reviewed = revisions::current_token(&tx, id).await.unwrap();
    tx.commit().await.unwrap();
    call(
        app,
        &format!("/api/private/community/submissions/{id}/disposition"),
        Some(json!({"action":action,"reason_code":"privacy","expected_review_token":reviewed})),
        Some(token),
    )
    .await
    .0
}

#[tokio::test]
#[ignore = "requires the explicitly owned, empty standard PostGIS database"]
async fn concurrent_approvals_keep_thread_watermarks_ordered() {
    assert!(std::env::var("UEC_STANDARD_COMMUNITY_ACCEPTANCE").as_deref() == Ok("1"));
    let dsn = std::env::var("UEC_DATABASE_URL").unwrap();
    let url = reqwest::Url::parse(&dsn).unwrap();
    assert!(url.host_str() == Some("127.0.0.1") && url.path() == "/uec");
    let mut pg = deadpool_postgres::Config::new();
    pg.url = Some(dsn);
    let pool = pg
        .create_pool(
            Some(deadpool_postgres::Runtime::Tokio1),
            tokio_postgres::NoTls,
        )
        .unwrap();
    let client = pool.get().await.unwrap();
    assert!(
        client
            .query_one("SELECT count(*) FROM uec.source_records", &[])
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0,
        "requires the empty standard fixture, never a retained reference"
    );
    let token = "synthetic-ordering-test-operator-token";
    let mail = email::Config::subscription_test_config();
    let mut config =
        CommunityConfig::local_pilot(true, 180, 180, 180, 1000, 2000, token.into()).unwrap();
    config.email = Some(mail.clone());
    config.subscriptions_enabled = true;
    let app = super::super::routes(config).with_state(ApiState {
        database: Some(pool.clone()),
        community_database: Some(pool.clone()),
        dev_preview_token: None,
        dev_test_release_id: None,
        dev_test_release_token: None,
    });
    let (root, _) = create(
        &app,
        json!({"email_updates":true,"thread_updates":true,"contact_email":"ordering@example.test"}),
    )
    .await;
    let thread = publish(&app, &pool, root, token, true).await;
    let sub: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&root],
        )
        .await
        .unwrap()
        .get(0);
    let (one, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":thread}),
    )
    .await;
    let reply_one = publish(&app, &pool, one, token, false).await;
    let (two, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":thread}),
    )
    .await;
    let reply_two = publish(&app, &pool, two, token, false).await;
    // Replay only ephemeral notification events, holding the earlier insert open.
    client
        .execute(
            "DELETE FROM uec.community_thread_events WHERE thread_id=$1",
            &[&thread],
        )
        .await
        .unwrap();
    let mut first = pool.get().await.unwrap();
    let tx = first.transaction().await.unwrap();
    published(&tx, one, reply_one, Some(thread), 1)
        .await
        .unwrap();
    let peer_pool = pool.clone();
    let peer = tokio::spawn(async move {
        let mut c = peer_pool.get().await.unwrap();
        let tx = c.transaction().await.unwrap();
        published(&tx, two, reply_two, Some(thread), 1)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    });
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    assert!(
        !peer.is_finished(),
        "a later approval overtook an uncommitted thread event"
    );
    // Unrelated threads may commit higher sequence numbers; confirmation must not adopt them.
    let (other, _) = create(&app, json!({})).await;
    let other_thread = publish(&app, &pool, other, token, true).await;
    let (other_reply, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":other_thread}),
    )
    .await;
    publish(&app, &pool, other_reply, token, false).await;
    assert!(confirm_follow(&app, &mail, sub).await == StatusCode::OK);
    assert!(
        client
            .query_one(
                "SELECT last_event_seq FROM uec.community_thread_subscriptions WHERE id=$1",
                &[&sub]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0,
        "confirmation adopted another thread's cursor"
    );
    tx.commit().await.unwrap();
    peer.await.unwrap();
    assert!(client.query_one("SELECT count(*) FROM uec.community_thread_events e JOIN uec.community_thread_subscriptions s ON s.thread_id=e.thread_id WHERE s.id=$1 AND e.seq>s.last_event_seq",&[&sub]).await.unwrap().get::<_,i64>(0)==2,"concurrent replies were skipped");
    assert!(dispose(&app, &pool, root, token, "remove").await == StatusCode::OK);
    assert!(dispose(&app, &pool, other, token, "remove").await == StatusCode::OK);
}

#[tokio::test]
#[ignore = "requires an assigned disposable v0 community development database"]
async fn confirmed_follows_batch_replies_and_honor_delivery_privacy_and_retention() {
    let dsn = std::env::var("UEC_THREAD_SUBSCRIPTIONS_TEST_DATABASE_URL")
        .expect("assigned disposable database required");
    let url = reqwest::Url::parse(&dsn).unwrap();
    assert!(url.host_str() == Some("127.0.0.1"));
    assert!(url.path().starts_with("/uec_thread_") && url.path().ends_with("_community_dev"));
    let mut pg = deadpool_postgres::Config::new();
    pg.url = Some(dsn);
    let pool = pg
        .create_pool(
            Some(deadpool_postgres::Runtime::Tokio1),
            tokio_postgres::NoTls,
        )
        .unwrap();
    let baseline: Value = serde_json::from_str(include_str!(
        "../../../pipeline/contracts/development-baseline.json"
    ))
    .unwrap();
    let client = pool.get().await.unwrap();
    let identity=client.query_one("SELECT manifest_sha256,row_count FROM uec.public_discovery_read_models WHERE release_id=$1",&[&baseline["release_id"].as_str().unwrap()]).await.unwrap();
    assert!(identity.get::<_, String>(0) == baseline["manifest_sha256"].as_str().unwrap());
    assert!(identity.get::<_, i32>(1) == 63601);
    let membership=client.query_one("SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)",&[]).await.unwrap();
    let before = (membership.get::<_, i64>(0), membership.get::<_, i64>(1));
    let token = "synthetic-subscription-operator-token-for-local-tests";
    let mail = email::Config::subscription_test_config();
    let mut config =
        CommunityConfig::local_pilot(true, 180, 180, 180, 1000, 2000, token.into()).unwrap();
    config.email = Some(mail.clone());
    config.subscriptions_enabled = true;
    let mut restricted = deadpool_postgres::Config::new();
    restricted.url = Some(
        std::env::var("UEC_THREAD_SUBSCRIPTIONS_RUNTIME_DATABASE_URL")
            .expect("restricted runtime role required"),
    );
    let restricted = restricted
        .create_pool(
            Some(deadpool_postgres::Runtime::Tokio1),
            tokio_postgres::NoTls,
        )
        .unwrap();
    let api = ApiState {
        database: Some(pool.clone()),
        community_database: Some(restricted.clone()),
        dev_preview_token: None,
        dev_test_release_id: None,
        dev_test_release_token: None,
    };
    let app = super::super::routes(config.clone()).with_state(api.clone());
    config
        .validate_email_schema(Some(&restricted))
        .await
        .unwrap();
    let captures = Arc::new(Mutex::new(Vec::<(String, Value)>::new()));
    let status = Arc::new(AtomicU16::new(503));
    let hold = Arc::new(AtomicBool::new(false));
    let entered = Arc::new(tokio::sync::Notify::new());
    let release = Arc::new(tokio::sync::Notify::new());
    let received = captures.clone();
    let answer = status.clone();
    let slow = hold.clone();
    let arrived = entered.clone();
    let unblock = release.clone();
    let provider = Router::new().route(
        "/send",
        post(move |headers: HeaderMap, Json(payload): Json<Value>| {
            let received = received.clone();
            let answer = answer.clone();
            let slow = slow.clone();
            let arrived = arrived.clone();
            let unblock = unblock.clone();
            async move {
                received
                    .lock()
                    .unwrap()
                    .push((headers["idempotency-key"].to_str().unwrap().into(), payload));
                if slow.load(Ordering::SeqCst) {
                    arrived.notify_one();
                    unblock.notified().await;
                }
                StatusCode::from_u16(answer.load(Ordering::SeqCst)).unwrap()
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/send", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, provider).await.unwrap() });
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(2))
        .build()
        .unwrap();
    let (root,receipt)=create(&app,json!({"email_updates":true,"email_consent_version":"until-opt-out-v1","thread_updates":true,"contact_email":"synthetic-follow@example.test","email_locale":"es"})).await;
    let sub: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&root],
        )
        .await
        .unwrap()
        .get(0);
    assert!(
        call(
            &app,
            "/api/community/subscriptions/confirm",
            Some(json!({"subscription_id":sub,"token":"0".repeat(64)})),
            None
        )
        .await
        .0 == StatusCode::NOT_FOUND
    );
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    client
        .execute(
            "UPDATE uec.community_thread_mail SET next_attempt_at=now() WHERE subscription_id=$1",
            &[&sub],
        )
        .await
        .unwrap();
    client
        .execute(
            "UPDATE uec.community_thread_subscriptions SET locale='fr' WHERE id=$1",
            &[&sub],
        )
        .await
        .unwrap();
    status.store(201, Ordering::SeqCst);
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    {
        let sent = captures.lock().unwrap();
        assert!(sent.len() == 2);
        assert!(
            sent[0] == sent[1],
            "delivery retries changed key or frozen payload"
        );
        assert!(sent[0].1["subject"] == "Confirmar actualizaciones");
    }
    assert!(
        client
            .query_one(
                "SELECT message IS NULL FROM uec.community_thread_mail WHERE subscription_id=$1",
                &[&sub]
            )
            .await
            .unwrap()
            .get::<_, bool>(0)
    );
    assert!(confirm_follow(&app, &mail, sub).await == StatusCode::OK);
    assert!(confirm_follow(&app, &mail, sub).await == StatusCode::OK);
    assert!(client.query_one("SELECT s.expires_at IS NULL AND c.expires_at IS NULL FROM uec.community_thread_subscriptions s JOIN uec.community_submission_contacts c ON c.submission_id=s.origin_submission_id WHERE s.id=$1",&[&sub]).await.unwrap().get::<_,bool>(0),"new consent unexpectedly expires");
    let thread = publish(&app, &pool, root, token, true).await;
    let public = call(
        &app,
        &format!("/api/community/contributions/{thread}"),
        None,
        None,
    )
    .await;
    assert!(public.0 == StatusCode::OK);
    assert!(!public.1.to_string().contains("synthetic-follow"));
    assert!(!public.1.to_string().contains("thread_updates"));
    let (unapproved, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":thread}),
    )
    .await;
    assert!(
        client
            .query_one("SELECT count(*) FROM uec.community_thread_events", &[])
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0
    );
    let reply1 = publish(&app, &pool, unapproved, token, false).await;
    let (second, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":thread}),
    )
    .await;
    publish(&app, &pool, second, token, false).await;
    publish(&app, &pool, unapproved, token, false).await;
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_thread_events WHERE thread_id=$1",
                &[&thread]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 2,
        "edits duplicated reply events"
    );
    assert!(
        !deliver_next(&api, &http, &mail, &endpoint).await.unwrap(),
        "digest ignored its grouping window"
    );
    client.execute("UPDATE uec.community_thread_events SET created_at=now()-interval '11 minutes' WHERE thread_id=$1",&[&thread]).await.unwrap();
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    assert!(!deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    {
        let sent = captures.lock().unwrap();
        assert!(sent.len() == 3);
        assert!(sent[2].1["subject"] == "Nouvelles réponses approuvées");
        assert!(
            !sent[2].1["text"]
                .as_str()
                .unwrap()
                .contains("Synthetic approved reply text")
        );
    }
    let stop = json!({"subscription_id":sub,"token":mail.subscription_token("unsubscribe",sub)});
    assert!(
        call(
            &app,
            "/api/community/subscriptions/unsubscribe",
            Some(stop.clone()),
            None
        )
        .await
        .0 == StatusCode::OK
    );
    assert!(
        call(
            &app,
            "/api/community/subscriptions/unsubscribe",
            Some(stop),
            None
        )
        .await
        .0 == StatusCode::OK
    );
    assert!(
        call(
            &app,
            &format!("/api/community/contributions/{reply1}"),
            None,
            None
        )
        .await
        .0 == StatusCode::OK
    );
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1",
                &[&root]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 1,
        "thread opt-out affected status contact"
    );
    // Explicit private receipt can request a new confirmation, and retries do not enqueue again.
    let follow =
        json!({"submission_id":root,"receipt_secret":receipt["receipt_secret"],"locale":"en"});
    assert!(
        call(
            &app,
            "/api/community/subscriptions",
            Some(follow.clone()),
            None
        )
        .await
        .0 == StatusCode::OK
    );
    assert!(
        call(&app, "/api/community/subscriptions", Some(follow), None)
            .await
            .0
            == StatusCode::OK
    );
    let sub: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&root],
        )
        .await
        .unwrap()
        .get(0);
    assert!(confirm_follow(&app, &mail, sub).await == StatusCode::OK);
    // A second contribution with the same verified mailbox still follows the root only once.
    let (duplicate,_)=create(&app,json!({"kind":"reply","parent_contribution_id":thread,"email_updates":true,"thread_updates":true,"contact_email":"synthetic-follow@example.test"})).await;
    let replacement: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&duplicate],
        )
        .await
        .unwrap()
        .get(0);
    assert!(confirm_follow(&app, &mail, replacement).await == StatusCode::OK);
    assert!(client.query_one("SELECT count(*) FROM uec.community_thread_subscriptions WHERE thread_id=$1 AND confirmed_at IS NOT NULL",&[&thread]).await.unwrap().get::<_,i64>(0)==1);
    publish(&app, &pool, duplicate, token, false).await;
    // Approved public content and confirmed follows survive routine private-intake expiry.
    client.execute("UPDATE uec.community_submissions SET created_at=now()-interval '200 days',claim='{}'::jsonb WHERE submission_id=$1",&[&duplicate]).await.unwrap();
    client
        .execute(
            "DELETE FROM uec.community_submission_contacts WHERE submission_id=$1",
            &[&duplicate],
        )
        .await
        .unwrap();
    assert!(
        client
            .query_one("SELECT uec.community_contribution_retained($1)", &[&thread])
            .await
            .unwrap()
            .get::<_, bool>(0)
    );
    client.execute("UPDATE uec.community_thread_events SET created_at=now()-interval '11 minutes' WHERE thread_id=$1",&[&thread]).await.unwrap();
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    // Holding the root after a digest was queued cancels the send; restoring it alone emits no event.
    let (held, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":thread}),
    )
    .await;
    publish(&app, &pool, held, token, false).await;
    client.execute("UPDATE uec.community_thread_events SET created_at=now()-interval '11 minutes' WHERE thread_id=$1",&[&thread]).await.unwrap();
    {
        let mut c = pool.get().await.unwrap();
        let tx = c.transaction().await.unwrap();
        prepare(&tx).await.unwrap();
        tx.commit().await.unwrap();
    }
    assert!(dispose(&app, &pool, root, token, "hold").await == StatusCode::OK);
    let sent_before = captures.lock().unwrap().len();
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    assert!(captures.lock().unwrap().len() == sent_before);
    publish(&app, &pool, root, token, true).await;
    // A signed provider complaint stops follows; forged and replayed events cannot change more state.
    let body = json!({"type":"email.complained","data":{"to":["synthetic-follow@example.test"]}})
        .to_string();
    let event_id = format!("evt-{}", Uuid::new_v4());
    let now = Utc::now().timestamp();
    let key = STANDARD
        .decode(
            mail.webhook_secret
                .as_deref()
                .unwrap()
                .trim_start_matches("whsec_"),
        )
        .unwrap();
    let mut mac = Hmac::<sha2_mac::Sha256>::new_from_slice(&key).unwrap();
    mac.update(format!("{event_id}.{now}.").as_bytes());
    mac.update(body.as_bytes());
    let signature = format!("v1,{}", STANDARD.encode(mac.finalize().into_bytes()));
    for (sig, expected) in [
        ("v1,forged".to_owned(), StatusCode::UNAUTHORIZED),
        (signature.clone(), StatusCode::OK),
        (signature, StatusCode::OK),
    ] {
        let request = Request::builder()
            .method("POST")
            .uri("/api/community/email/events")
            .header("svix-id", &event_id)
            .header("svix-timestamp", now.to_string())
            .header("svix-signature", sig)
            .body(Body::from(body.clone()))
            .unwrap();
        assert!(app.clone().oneshot(request).await.unwrap().status() == expected);
    }
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_thread_subscriptions WHERE thread_id=$1",
                &[&thread]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0
    );
    // Live source suppression is checked at send, even after eligibility passed at publication.
    let anchor=client.query_one("SELECT facility_id,source_record_id FROM uec.map_facilities_public_discovery_read_model WHERE release_id=$1 ORDER BY facility_id LIMIT 1",&[&baseline["release_id"].as_str().unwrap()]).await.unwrap();
    let facility: Uuid = anchor.get(0);
    let source: Uuid = anchor.get(1);
    let (anchored,_)=create(&app,json!({"kind":"evidence","target_record_id":facility,"email_updates":true,"thread_updates":true,"contact_email":"synthetic-anchor@example.test"})).await;
    let anchor_sub: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&anchored],
        )
        .await
        .unwrap()
        .get(0);
    assert!(confirm_follow(&app, &mail, anchor_sub).await == StatusCode::OK);
    let anchor_thread = publish(&app, &pool, anchored, token, false).await;
    let (reply, _) = create(
        &app,
        json!({"kind":"reply","parent_contribution_id":anchor_thread}),
    )
    .await;
    publish(&app, &pool, reply, token, false).await;
    client.execute("UPDATE uec.community_thread_events SET created_at=now()-interval '11 minutes' WHERE thread_id=$1",&[&anchor_thread]).await.unwrap();
    client.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES($1,'public_access_revoked','privacy','ethics-v1','synthetic-subscription-test')",&[&source]).await.unwrap();
    let sent_before = captures.lock().unwrap().len();
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    assert!(captures.lock().unwrap().len() == sent_before);
    client.execute("INSERT INTO uec.record_access_events(source_record_id,action,reason_category,policy_version,maintainer) VALUES($1,'public_access_restored','privacy','ethics-v1','synthetic-subscription-test')",&[&source]).await.unwrap();
    assert!(dispose(&app, &pool, anchored, token, "remove").await == StatusCode::OK);
    // Quotas are shared with the original outbox and never reset by a retry.
    client
        .execute(
            "UPDATE uec.community_email_send_budget SET attempts=90 WHERE period='day'",
            &[],
        )
        .await
        .unwrap();
    let (pending,_)=create(&app,json!({"contact_email":"synthetic-pending@example.test","email_updates":true,"thread_updates":true})).await;
    assert!(deliver_next(&api, &http, &mail, &endpoint).await.unwrap());
    assert!(client.query_one("SELECT attempts=0 AND next_attempt_at>now() FROM uec.community_thread_mail m JOIN uec.community_thread_subscriptions s ON s.id=m.subscription_id WHERE s.origin_submission_id=$1",&[&pending]).await.unwrap().get::<_,bool>(0));
    client
        .execute("UPDATE uec.community_email_send_budget SET attempts=0", &[])
        .await
        .unwrap();
    // An unsubscribe acknowledges only after an already-reserved in-flight send releases its lock.
    let (racing,_)=create(&app,json!({"contact_email":"synthetic-race@example.test","email_updates":true,"thread_updates":true})).await;
    let racing_sub: Uuid = client
        .query_one(
            "SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",
            &[&racing],
        )
        .await
        .unwrap()
        .get(0);
    hold.store(true, Ordering::SeqCst);
    let send_api = api.clone();
    let send_http = http.clone();
    let send_mail = mail.clone();
    let send_endpoint = endpoint.clone();
    let sending = tokio::spawn(async move {
        deliver_next(&send_api, &send_http, &send_mail, &send_endpoint).await
    });
    tokio::time::timeout(std::time::Duration::from_secs(2), entered.notified())
        .await
        .unwrap();
    let stopping_app = app.clone();
    let stopping_token = mail.subscription_token("unsubscribe", racing_sub);
    let stopping = tokio::spawn(async move {
        call(
            &stopping_app,
            "/api/community/subscriptions/unsubscribe",
            Some(json!({"subscription_id":racing_sub,"token":stopping_token})),
            None,
        )
        .await
        .0
    });
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    assert!(
        !stopping.is_finished(),
        "unsubscribe raced past an in-flight delivery"
    );
    release.notify_one();
    assert!(sending.await.unwrap().unwrap());
    assert!(stopping.await.unwrap() == StatusCode::OK);
    hold.store(false, Ordering::SeqCst);
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_thread_mail WHERE subscription_id=$1",
                &[&racing_sub]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0
    );
    // A queued message cannot send after the thread is withdrawn; erasure cascades through jobs.
    let removed = call(
        &app,
        &format!("/api/private/community/submissions/{root}/disposition"),
        Some(json!({"action":"remove","reason_code":"privacy"})),
        Some(token),
    )
    .await;
    assert!(removed.0 == StatusCode::OK);
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_thread_subscriptions WHERE thread_id=$1",
                &[&thread]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0
    );
    assert!(
        client
            .query_one(
                "SELECT count(*) FROM uec.community_thread_events WHERE thread_id=$1",
                &[&thread]
            )
            .await
            .unwrap()
            .get::<_, i64>(0)
            == 0
    );
    let mut cleanup_client = pool.get().await.unwrap();
    let tx = cleanup_client.transaction().await.unwrap();
    tx.execute("UPDATE uec.community_thread_subscriptions SET expires_at=now()-interval '1 second' WHERE origin_submission_id=$1",&[&pending]).await.unwrap();
    tx.commit().await.unwrap();
    // Pausing new follows keeps opt-out and scheduled retention operational.
    let mut paused = config.clone();
    paused.subscriptions_enabled = false;
    let paused = super::super::routes(paused).with_state(api.clone());
    assert!(call(&paused,"/api/community/subscriptions/unsubscribe",Some(json!({"subscription_id":racing_sub,"token":mail.subscription_token("unsubscribe",racing_sub)})),None).await.0==StatusCode::OK);
    assert!(
        call(
            &paused,
            "/api/private/community/maintenance",
            Some(json!({})),
            Some(token)
        )
        .await
        .0 == StatusCode::OK
    );
    assert!(client.query_one("SELECT count(*) FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",&[&pending]).await.unwrap().get::<_,i64>(0)==0);
    // New status consent survives raw-payload/receipt expiry. Old clients keep
    // the previously disclosed deadline; migration must never renew them.
    let (ongoing,_) = create(&app,json!({"contact_email":"synthetic-ongoing@example.test","email_updates":true,"email_consent_version":"until-opt-out-v1","thread_updates":true})).await;
    let ongoing_sub:Uuid=client.query_one("SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",&[&ongoing]).await.unwrap().get(0);
    assert!(confirm_follow(&app,&mail,ongoing_sub).await==StatusCode::OK);
    let (legacy,_) = create(&app,json!({"contact_email":"synthetic-legacy@example.test","email_updates":true,"thread_updates":true})).await;
    let legacy_sub:Uuid=client.query_one("SELECT id FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1",&[&legacy]).await.unwrap().get(0);
    // Simulate a pending request enrolled before the new consent policy.
    client.execute("UPDATE uec.community_thread_subscriptions SET consent_version='legacy-180-day-v1' WHERE id=$1",&[&legacy_sub]).await.unwrap();
    assert!(confirm_follow(&app,&mail,legacy_sub).await==StatusCode::OK);
    let legacy_deadline:chrono::DateTime<Utc>=client.query_one("SELECT expires_at FROM uec.community_thread_subscriptions WHERE id=$1",&[&legacy_sub]).await.unwrap().get(0);
    assert!(confirm_follow(&app,&mail,legacy_sub).await==StatusCode::OK);
    assert!(client.query_one("SELECT expires_at=$2 FROM uec.community_thread_subscriptions WHERE id=$1",&[&legacy_sub,&legacy_deadline]).await.unwrap().get::<_,bool>(0));
    assert!(client.query_one("SELECT expires_at IS NOT NULL AND consent_version='legacy-180-day-v1' FROM uec.community_submission_contacts WHERE submission_id=$1",&[&legacy]).await.unwrap().get::<_,bool>(0));
    client.execute("UPDATE uec.community_submissions SET created_at=now()-interval '200 days' WHERE submission_id IN ($1,$2)",&[&ongoing,&legacy]).await.unwrap();
    assert!(call(&app,"/api/private/community/maintenance",Some(json!({})),Some(token)).await.0==StatusCode::OK);
    assert!(client.query_one("SELECT claim='{}'::jsonb AND receipt_secret_sha256 IS NULL FROM uec.community_submissions WHERE submission_id=$1",&[&ongoing]).await.unwrap().get::<_,bool>(0));
    assert!(client.query_one("SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1 AND expires_at IS NULL",&[&ongoing]).await.unwrap().get::<_,i64>(0)==1);
    assert!(client.query_one("SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1",&[&legacy]).await.unwrap().get::<_,i64>(0)==0);
    client.execute("UPDATE uec.community_email_outbox SET next_attempt_at=now()+interval '2 days' WHERE finished_at IS NULL",&[]).await.unwrap();
    client.execute("DELETE FROM uec.community_email_send_budget",&[]).await.unwrap();
    let followup=Uuid::new_v4();
    assert!(call(&app,&format!("/api/private/community/submissions/{ongoing}/reply"),Some(json!({"request_id":followup,"message":"Synthetic continued follow-up"})),Some(token)).await.0==StatusCode::ACCEPTED);
    assert!(email::deliver_next(&restricted,&http,&mail,&endpoint).await.unwrap());
    assert!(client.query_one("SELECT delivery_outcome='accepted' AND content IS NULL FROM uec.community_email_outbox WHERE id=$1",&[&followup]).await.unwrap().get::<_,bool>(0));
    let mut mac=Hmac::<sha2_mac::Sha256>::new_from_slice(b"dummy-test-signing-keydummy-test-signing-key").unwrap();
    mac.update(b"uec-submission-email-unsubscribe-v1:");mac.update(ongoing.as_bytes());
    let stop_token:String=mac.finalize().into_bytes().iter().map(|b|format!("{b:02x}")).collect();
    assert!(call(&app,"/api/community/email/unsubscribe",Some(json!({"submission_id":ongoing,"token":stop_token})),None).await.0==StatusCode::OK);
    assert!(client.query_one("SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1",&[&ongoing]).await.unwrap().get::<_,i64>(0)==0);
    assert!(client.query_one("SELECT count(*) FROM uec.community_thread_subscriptions WHERE id=$1 AND expires_at IS NULL",&[&ongoing_sub]).await.unwrap().get::<_,i64>(0)==1,"status opt-out affected a confirmed follow");
    assert!(call(&app,"/api/community/subscriptions/unsubscribe",Some(json!({"subscription_id":ongoing_sub,"token":mail.subscription_token("unsubscribe",ongoing_sub)})),None).await.0==StatusCode::OK);
    assert!(client.query_one("SELECT (SELECT count(*) FROM uec.community_submission_contacts WHERE submission_id=$1)+(SELECT count(*) FROM uec.community_thread_subscriptions WHERE origin_submission_id=$1)",&[&ongoing]).await.unwrap().get::<_,i64>(0)==0,"email retained after both permissions ended");
    let after=client.query_one("SELECT (SELECT count(*) FROM uec.source_records),(SELECT count(*) FROM uec.release_members)",&[]).await.unwrap();
    assert!(
        (after.get::<_, i64>(0), after.get::<_, i64>(1)) == before,
        "curated membership changed"
    );
    server.abort();
}
