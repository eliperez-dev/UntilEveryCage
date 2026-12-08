//! Account-free community intake. Submitted material stays restricted; the
//! public endpoints can only expose operator-linked rows in the live release
//! projection, which rechecks the current privacy and publication gates.
mod email;
mod subscriptions;
mod secure;
mod publications;
mod review;
mod operations;
mod revisions;
mod references;
#[cfg(test)]
mod intake_tests;

use crate::{v2_error, ApiState};
use axum::{
    extract::rejection::{JsonRejection, PathRejection, QueryRejection},
    extract::{DefaultBodyLimit, Extension, Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

const MAX_BODY: usize = 12 * 1024;
const WARNING: &str = "Community-submitted claim — unreviewed and not verified or project-approved by Until Every Cage.";
const ISO_3166_ALPHA2: &str = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";

#[derive(Clone)]
pub struct CommunityConfig {
    pub enabled: bool,
    pub public_enabled: bool,
    pub subscriptions_enabled: bool,
    pub retention_days: i64,
    pub contact_retention_days: i64,
    pub receipt_days: i64,
    pub daily_intake_cap: i64,
    pub pending_cap: i64,
    operator_tokens: Vec<String>,
    operators: Vec<ConfiguredOperator>,
    secure: secure::Config,
    email: Option<email::Config>,
}

impl CommunityConfig {
    pub fn disabled() -> Self {
        Self {
            enabled: false,
            public_enabled: false,
            subscriptions_enabled: false,
            retention_days: 0,
            contact_retention_days: 0,
            receipt_days: 0,
            daily_intake_cap: 0,
            pending_cap: 0,
            operator_tokens: Vec::new(),
            operators: Vec::new(),
            secure: secure::Config::disabled(),
            email: None,
        }
    }

    /// Construct an injected local-pilot configuration for tests and callers
    /// that already parsed their settings; no process environment mutation is
    /// needed.
    pub fn local_pilot(
        public_enabled: bool,
        retention_days: i64,
        contact_retention_days: i64,
        receipt_days: i64,
        daily_intake_cap: i64,
        pending_cap: i64,
        operator_token: String,
    ) -> Result<Self, String> {
        if retention_days <= 0
            || contact_retention_days <= 0
            || receipt_days <= 0
            || daily_intake_cap <= 0
            || pending_cap <= 0
        {
            return Err("community retention and capacity values must be positive".into());
        }
        if contact_retention_days > retention_days
            || receipt_days > retention_days
            || retention_days > 365
            || contact_retention_days > 365
            || daily_intake_cap > 1000
            || pending_cap > 10000
        {
            return Err("community limits exceed the configured safe maximum".into());
        }
        if !(32..=512).contains(&operator_token.len()) {
            return Err("UEC_COMMUNITY_OPERATOR_TOKEN must be 32 to 512 bytes".into());
        }
        Ok(Self {
            enabled: true,
            public_enabled,
            subscriptions_enabled: false,
            retention_days,
            contact_retention_days,
            receipt_days,
            daily_intake_cap,
            pending_cap,
            operator_tokens: vec![operator_token],
            operators: Vec::new(),
            secure: secure::Config::disabled(),
            email: None,
        })
    }

    /// Parse configuration once at startup. The disabled default needs no
    /// secrets. Production additionally requires a separate restricted pool,
    /// validated by the binary before it binds.
    pub fn from_env(mode: &str) -> Result<Self, String> {
        fn bool_env(name: &str, default: bool) -> Result<bool, String> {
            match std::env::var(name) {
                Err(std::env::VarError::NotPresent) => Ok(default),
                Err(_) => Err(format!("{name} is not valid UTF-8")),
                Ok(value) => match value.as_str() {
                    "true" => Ok(true),
                    "false" => Ok(false),
                    _ => Err(format!("{name} must be true or false")),
                },
            }
        }
        fn positive(name: &str) -> Result<i64, String> {
            let value = std::env::var(name)
                .map_err(|_| format!("{name} is required when community intake is enabled"))?;
            let parsed = value
                .parse::<i64>()
                .map_err(|_| format!("{name} must be a positive integer"))?;
            if parsed <= 0 {
                return Err(format!("{name} must be a positive integer"));
            }
            Ok(parsed)
        }
        let enabled = bool_env("UEC_COMMUNITY_ENABLED", false)?;
        let public_enabled = bool_env("UEC_COMMUNITY_PUBLIC_ENABLED", false)?;
        let email_enabled = bool_env("UEC_COMMUNITY_EMAIL_ENABLED", false)?;
        let subscriptions_enabled = bool_env("UEC_COMMUNITY_SUBSCRIPTIONS_ENABLED", false)?;
        if subscriptions_enabled && !enabled { return Err("thread subscriptions require community intake".into()); }
        if !enabled {
            if email_enabled {
                return Err("community email requires enabled community intake".into());
            }
            if std::env::var("UEC_COMMUNITY_SECURE_ENABLED").is_ok_and(|value| value != "false") {
                return Err("encrypted inbox requires enabled community intake".into());
            }
            if public_enabled {
                return Err("public community claims require enabled intake".into());
            }
            return Ok(Self::disabled());
        }
        let retention_days = positive("UEC_COMMUNITY_RETENTION_DAYS")?;
        let contact_retention_days = positive("UEC_COMMUNITY_CONTACT_RETENTION_DAYS")?;
        let receipt_days = positive("UEC_COMMUNITY_RECEIPT_DAYS")?;
        let daily_intake_cap = positive("UEC_COMMUNITY_DAILY_INTAKE_CAP")?;
        let pending_cap = positive("UEC_COMMUNITY_PENDING_CAP")?;
        let setting = |name| match std::env::var(name) {
            Ok(value) => Ok(Some(value)),
            Err(std::env::VarError::NotPresent) => Ok(None),
            Err(_) => Err(format!("{name} is not valid UTF-8")),
        };
        let (tokens, operators) = configured_operators(
            setting("UEC_COMMUNITY_OPERATOR_TOKEN")?,
            setting("UEC_COMMUNITY_OPERATOR_TOKENS")?,
            setting("UEC_COMMUNITY_OPERATORS")?,
        )?;
        let mut config = Self::local_pilot(
            public_enabled,
            retention_days,
            contact_retention_days,
            receipt_days,
            daily_intake_cap,
            pending_cap,
            tokens[0].clone(),
        )?;
        config.operator_tokens = tokens;
        config.operators = operators;
        config.secure = secure::Config::from_env(mode)?;
        if email_enabled {
            config.email = Some(email::Config::from_env()?);
        }
        config.subscriptions_enabled = subscriptions_enabled;
        if config.subscriptions_enabled && (!public_enabled || config.email.is_none()) { return Err("thread subscriptions require public Community and email delivery".into()); }
        if subscriptions_enabled && !config.email.as_ref().and_then(|c|c.webhook_secret.as_deref()).is_some_and(subscriptions::valid_webhook_secret) { return Err("thread subscriptions require a valid UEC_COMMUNITY_EMAIL_WEBHOOK_SECRET".into()); }
        Ok(config)
    }

    pub async fn validate_email_schema(&self, pool: Option<&deadpool_postgres::Pool>) -> Result<(), &'static str> {
        if self.email.is_none() { return Ok(()); }
        let client = pool.ok_or("community_email_pool_missing")?.get().await.map_err(|_| "community_email_pool_unavailable")?;
        client.query("SELECT c.email_updates,c.consent_version, o.id,o.budget_defer_allowed,b.attempts FROM uec.community_submission_contacts c CROSS JOIN uec.community_email_outbox o CROSS JOIN uec.community_email_send_budget b LIMIT 0", &[])
            .await.map_err(|_| "community_email_migration_missing")?;
        let writes: bool = client.query_one("SELECT has_table_privilege('uec.community_email_outbox', 'INSERT') AND has_table_privilege('uec.community_email_outbox', 'UPDATE') AND has_table_privilege('uec.community_email_outbox', 'DELETE') AND has_table_privilege('uec.community_email_send_budget','SELECT') AND has_table_privilege('uec.community_email_send_budget','INSERT') AND has_table_privilege('uec.community_email_send_budget','UPDATE') AND has_table_privilege('uec.community_email_send_budget','DELETE')", &[])
            .await.map_err(|_| "community_email_outbox_permissions")?.get(0);
        if !writes { return Err("community_email_outbox_permissions"); }
        if self.subscriptions_enabled { subscriptions::validate_schema(&client).await?; }
        Ok(())
    }

    pub fn start_email_worker(&self, api: &ApiState) {
        if let (Some(config), Some(_)) = (&self.email, &api.community_database) {
            tokio::spawn(email::run(api.clone(), config.clone(), self.subscriptions_enabled));
        }
    }
}

pub fn routes(config: CommunityConfig) -> Router<ApiState> {
    Router::new()
        .merge(secure::routes())
        .merge(publications::routes())
        .merge(operations::routes())
        .merge(subscriptions::routes())
        .route("/api/community/email/unsubscribe", post(email::unsubscribe))
        .route("/api/community/capabilities", get(capabilities))
        .route("/api/community/submissions", post(create_submission))
        .route("/api/private/community/posts", post(create_moderator_submission))
        .route("/api/community/status", post(submission_status))
        .route("/api/private/community/submissions", get(review::queue))
        .route("/api/private/community/submissions/{submission_id}/history", get(review::history))
        .route("/api/private/community/submissions/{submission_id}/publication", get(revisions::publication))
        .route(
            "/api/private/community/submissions/{submission_id}/disposition",
            post(disposition),
        )
        .route("/api/private/community/submissions/{submission_id}/reply", post(email::reply))
        .route("/api/private/community/maintenance", post(maintenance))
        .route("/api/community/claims", get(public_claims))
        .route("/api/community/claims/{submission_id}", get(public_claim))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(Extension(CommunityState { config }))
        .layer(middleware::from_fn(no_store))
}

#[derive(Clone)]
struct CommunityState {
    config: CommunityConfig,
}

async fn no_store(request: axum::extract::Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-store, max-age=0"),
    );
    response
        .headers_mut()
        .insert("pragma", HeaderValue::from_static("no-cache"));
    response
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SubmissionInput {
    pub kind: String,
    pub target_contribution_id: Option<Uuid>,
    pub report_reason: Option<String>,
    pub target_record_id: Option<Uuid>,
    pub parent_contribution_id: Option<Uuid>,
    pub public_username: Option<String>,
    pub duplicate_record_id: Option<Uuid>,
    pub label: Option<String>,
    pub country_code: Option<String>,
    pub locality: Option<String>,
    pub claimed_activity: Option<String>,
    pub location_text: Option<String>,
    pub claimed_latitude: Option<f64>,
    pub claimed_longitude: Option<f64>,
    pub claimed_precision: Option<String>,
    pub location_input_method: Option<String>,
    pub source_url: Option<String>,
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_urls: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub publication_consent: bool,
    pub private_note: Option<String>,
    pub observed_on: Option<String>,
    pub description: Option<String>,
    pub expected_behavior: Option<String>,
    pub reproduction_steps: Option<String>,
    pub page_url: Option<String>,
    pub contact_email: Option<String>,
    #[serde(default)]
    pub email_updates: bool,
    pub email_consent_version: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub thread_updates: bool,
    pub email_locale: Option<String>,
    pub consent: bool,
}

fn is_false(value: &bool) -> bool { !value }
fn nonblank(value: &Option<String>, max: usize) -> bool {
    value
        .as_ref()
        .is_some_and(|s| !s.trim().is_empty() && s.len() <= max)
}
fn valid_url(value: &str) -> bool {
    if value.len() > 2048
        || value.trim() != value
        || value.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return false;
    }
    let Ok(url) = reqwest::Url::parse(value) else {
        return false;
    };
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|host| !host.is_empty())
        && url.username().is_empty()
        && url.password().is_none()
}
fn valid_email(value: &str) -> bool {
    value.len() <= 254
        && !value.chars().any(char::is_control)
        && value.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && local.len() <= 64
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && !value.contains(' ')
        })
}
fn valid_public_username(value: &str) -> bool {
    !value.trim().is_empty() && value.chars().count() <= 40 && value.len() <= 160
        && !value.chars().any(char::is_control)
}
fn validate(input: &SubmissionInput) -> Result<(), &'static str> {
    if input.kind == "report" {
        if input.target_contribution_id.is_none()
            || !input.report_reason.as_deref().is_some_and(|reason| ["privacy","abuse","incorrect","other"].contains(&reason))
            || !nonblank(&input.description,2000) {
            return Err("report requires a public contribution, a supported reason and an explanation");
        }
        if input.target_record_id.is_some() || input.parent_contribution_id.is_some() || input.public_username.is_some()
            || input.duplicate_record_id.is_some() || input.label.is_some() || input.country_code.is_some()
            || input.locality.is_some() || input.claimed_activity.is_some() || input.location_text.is_some()
            || input.claimed_latitude.is_some() || input.claimed_longitude.is_some() || input.claimed_precision.is_some()
            || input.location_input_method.is_some() || input.source_url.is_some() || input.title.is_some()
            || !input.source_urls.is_empty() || input.publication_consent || input.private_note.is_some()
            || input.observed_on.is_some() || input.expected_behavior.is_some() || input.reproduction_steps.is_some()
            || input.page_url.is_some() {
            return Err("reports accept only a contribution, reason, private explanation and follow-up fields");
        }
    } else if input.target_contribution_id.is_some() || input.report_reason.is_some() {
        return Err("report fields require kind report");
    }
    if input.public_username.as_ref().is_some_and(|s| !valid_public_username(s)) {
        return Err("public username must be between one and forty characters without control characters");
    }
    if (input.parent_contribution_id.is_some() && input.kind != "reply")
        || (input.public_username.is_some() && !["facility", "evidence", "general", "reply"].contains(&input.kind.as_str())) {
        return Err("public author and thread fields require a supported public contribution");
    }
    if input.kind == "general" && (!nonblank(&input.title,160) || !nonblank(&input.description,2000)
        || input.target_record_id.is_some() || input.duplicate_record_id.is_some() || input.label.is_some()
        || input.locality.is_some() || input.claimed_activity.is_some() || input.location_text.is_some()
        || input.claimed_latitude.is_some() || input.claimed_longitude.is_some() || input.claimed_precision.is_some()
        || input.location_input_method.is_some() || input.observed_on.is_some()) {
        return Err("general posts require a title and message, with no facility or observation fields");
    }
    if input.kind == "reply" && (input.target_record_id.is_some() || input.duplicate_record_id.is_some()
        || input.title.is_some() || input.source_url.is_some() || !input.source_urls.is_empty()
        || input.private_note.is_some() || input.observed_on.is_some() || input.label.is_some()
        || input.country_code.is_some() || input.locality.is_some() || input.claimed_activity.is_some()
        || input.location_text.is_some() || input.claimed_latitude.is_some() || input.claimed_longitude.is_some()
        || input.claimed_precision.is_some() || input.location_input_method.is_some()) {
        return Err("replies accept only thread, text, public username and private follow-up fields");
    }
    if input.title.as_ref().is_some_and(|s| s.len() > 160 || s.trim().is_empty())
        || input.private_note.as_ref().is_some_and(|s| s.len() > 2000)
        || input.source_urls.len() > 8 || input.source_urls.iter().any(|s| !valid_url(s)) {
        return Err("contribution title, private note or source links are invalid");
    }
    if input.publication_consent && !["evidence", "facility", "general", "reply"].contains(&input.kind.as_str()) {
        return Err("publication permission requires a supported community post or reply");
    }
    if input.publication_consent && input.kind == "evidence" && (!nonblank(&input.title, 160) || !nonblank(&input.description, 2000)) {
        return Err("public evidence requires a title and explanation");
    }
    if input.thread_updates && (!input.email_updates || input.contact_email.is_none() || !input.publication_consent || !matches!(input.kind.as_str(), "general"|"facility"|"evidence"|"reply")) { return Err("thread updates require a public post and email follow-up"); }
    if input.email_locale.as_deref().is_some_and(|locale| !subscriptions::valid_locale(locale)) { return Err("email locale is invalid"); }
    if input.email_consent_version.as_deref().is_some_and(|v| v != "until-opt-out-v1")
        || (input.email_consent_version.is_some() && (!input.email_updates || input.contact_email.is_none())) {
        return Err("email consent requires email follow-up and a supported consent version");
    }
    if input.email_updates && input.contact_email.is_none() {
        return Err("email_updates requires contact_email");
    }
    if ![
        "facility",
        "general",
        "evidence",
        "correction",
        "duplicate",
        "privacy_removal",
        "bug",
        "reply",
        "report",
    ]
    .contains(&input.kind.as_str())
    {
        return Err("kind is invalid");
    }
    if !input.consent {
        return Err("consent must be true");
    }
    if input.label.as_ref().is_some_and(|v| v.len() > 160)
        || input.locality.as_ref().is_some_and(|v| v.len() > 160)
        || input
            .claimed_activity
            .as_ref()
            .is_some_and(|v| v.len() > 160)
        || input.location_text.as_ref().is_some_and(|v| v.len() > 1000)
        || input.description.as_ref().is_some_and(|v| v.len() > 2000)
        || input
            .expected_behavior
            .as_ref()
            .is_some_and(|v| v.len() > 1000)
        || input
            .reproduction_steps
            .as_ref()
            .is_some_and(|v| v.len() > 2000)
        || input.page_url.as_ref().is_some_and(|v| v.len() > 1000)
    {
        return Err("one or more fields exceed their length limit");
    }
    if input.country_code.as_ref().is_some_and(|v| {
        v != "unknown" && !ISO_3166_ALPHA2.split_whitespace().any(|code| code == v)
    }) {
        return Err("country_code must be an uppercase two-letter code");
    }
    if input.claimed_latitude.is_some() != input.claimed_longitude.is_some() {
        return Err("latitude and longitude must be provided together");
    }
    if input
        .claimed_latitude
        .is_some_and(|v| !v.is_finite() || !(-90.0..=90.0).contains(&v))
        || input
            .claimed_longitude
            .is_some_and(|v| !v.is_finite() || !(-180.0..=180.0).contains(&v))
    {
        return Err("claimed coordinates are out of range");
    }
    if input
        .claimed_precision
        .as_ref()
        .is_some_and(|v| !["unknown", "exact", "coarse", "unmapped"].contains(&v.as_str()))
    {
        return Err("claimed_precision is invalid");
    }
    if input.claimed_latitude.is_some() && input.claimed_precision.as_deref() == Some("unmapped") {
        return Err("unmapped precision cannot include coordinates");
    }
    if input
        .location_input_method
        .as_ref()
        .is_some_and(|v| !["manual_pin", "text", "unknown"].contains(&v.as_str()))
    {
        return Err("location_input_method is invalid");
    }
    if input.location_input_method.as_deref() == Some("manual_pin")
        && input.claimed_latitude.is_none()
    {
        return Err("manual_pin requires a claimed coordinate pair");
    }
    if input.source_url.as_ref().is_some_and(|v| !valid_url(v)) {
        return Err("source_url must be an http(s) URL without credentials");
    }
    if input.page_url.as_ref().is_some_and(|v| !valid_url(v)) {
        return Err("page_url must be an http(s) URL without credentials");
    }
    if input.kind != "bug"
        && (input.expected_behavior.is_some()
            || input.reproduction_steps.is_some()
            || input.page_url.is_some())
    {
        return Err("bug report fields require kind bug");
    }
    if input
        .observed_on
        .as_ref()
        .is_some_and(|v| NaiveDate::parse_from_str(v, "%Y-%m-%d").is_err())
    {
        return Err("observed_on must be an ISO date");
    }
    if input
        .contact_email
        .as_ref()
        .is_some_and(|v| !valid_email(v))
    {
        return Err("contact_email is invalid");
    }
    match input.kind.as_str() {
        "reply" if input.parent_contribution_id.is_none() || !input.publication_consent || !nonblank(&input.description, 2000) => {
            Err("reply requires an available thread, text and publication permission")
        }
        "bug"
            if !nonblank(&input.description, 2000)
                || !nonblank(&input.reproduction_steps, 2000) =>
        {
            Err("bug requires a description and reproduction steps")
        }
        "facility" if !nonblank(&input.label, 160) => Err("facility requires a label"),
        "facility" if !nonblank(&input.claimed_activity, 160) => Err("facility requires a primary activity"),
        "evidence"
            if input.target_record_id.is_none()
                || (input.source_url.is_none() && !nonblank(&input.description, 2000)) =>
        {
            Err("evidence requires target_record_id and a description or source_url")
        }
        "correction" | "privacy_removal"
            if input.target_record_id.is_none() || !nonblank(&input.description, 2000) =>
        {
            Err("this submission requires target_record_id and description")
        }
        "duplicate"
            if input.target_record_id.is_none()
                || input.duplicate_record_id.is_none()
                || input.target_record_id == input.duplicate_record_id =>
        {
            Err("duplicate requires two distinct record IDs")
        }
        _ => Ok(()),
    }
}

fn restricted_claim(input: &SubmissionInput) -> Result<Value, serde_json::Error> {
    let mut claim = serde_json::to_value(input)?;
    if let Some(fields) = claim.as_object_mut() {
        fields.retain(|name, value| !matches!(name.as_str(), "contact_email" | "email_updates" | "email_consent_version" | "thread_updates" | "email_locale") && !value.is_null());
        if fields.get("country_code").and_then(Value::as_str) == Some("unknown") {
            fields.remove("country_code");
        }
    }
    Ok(claim)
}

fn disabled() -> Response {
    v2_error(
        StatusCode::NOT_FOUND,
        "community_unavailable",
        "community intake unavailable",
    )
}
fn unavailable() -> Response {
    v2_error(
        StatusCode::SERVICE_UNAVAILABLE,
        "community_unavailable",
        "community service unavailable",
    )
}
fn intake_unavailable(stage:&str,error:Option<&tokio_postgres::Error>)->Response {
    let wrong_type=error.and_then(|error|std::error::Error::source(error))
        .and_then(|source|source.downcast_ref::<tokio_postgres::types::WrongType>()).map(ToString::to_string);
    eprintln!("{}",json!({"event":"community_intake_failure","stage":stage,
        "sqlstate":error.and_then(|error|error.code()).map(|code|code.code()),"parameter_type_error":wrong_type}));
    unavailable()
}
fn bad(message: &'static str) -> Response {
    v2_error(
        StatusCode::BAD_REQUEST,
        "invalid_community_submission",
        message,
    )
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let n = a.len().max(b.len());
    let mut difference = a.len() ^ b.len();
    for i in 0..n {
        difference |= (a.get(i).copied().unwrap_or(0) ^ b.get(i).copied().unwrap_or(0)) as usize;
    }
    difference == 0
}
/// Keep the singular setting for existing deployments. The plural setting is
/// a JSON array so tokens never depend on delimiter/whitespace trimming rules.
fn operator_tokens_from_settings(single: Option<String>, multiple: Option<String>) -> Result<Vec<String>, String> {
    let mut tokens = Vec::new();
    if let Some(token) = single {
        tokens.push(token);
    }
    if let Some(encoded) = multiple {
        let additional: Vec<String> = serde_json::from_str(&encoded)
            .map_err(|_| "UEC_COMMUNITY_OPERATOR_TOKENS must be a JSON array of token strings".to_string())?;
        if additional.is_empty() || additional.len() > 32 {
            return Err("UEC_COMMUNITY_OPERATOR_TOKENS must contain 1 to 32 tokens".into());
        }
        tokens.extend(additional);
    }
    if tokens.is_empty() {
        return Err("UEC_COMMUNITY_OPERATOR_TOKEN or UEC_COMMUNITY_OPERATOR_TOKENS is required when community intake is enabled".into());
    }
    if tokens.iter().any(|token| !(32..=512).contains(&token.len())) {
        return Err("community operator tokens must each be 32 to 512 bytes".into());
    }
    tokens.sort();
    tokens.dedup();
    if tokens.len() > 32 {
        return Err("configure at most 32 distinct community operator tokens".into());
    }
    Ok(tokens)
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfiguredOperator {
    id: String,
    label: String,
    token: String,
    #[serde(default)]
    public_name: Option<String>,
}
#[derive(Clone, Serialize)]
struct OperatorIdentity {
    id: Option<String>,
    label: String,
    posting_enabled: bool,
    public_name: Option<String>,
}
fn configured_operators(single: Option<String>, multiple: Option<String>, named: Option<String>) -> Result<(Vec<String>, Vec<ConfiguredOperator>), String> {
    let mut tokens = if single.is_some() || multiple.is_some() {
        operator_tokens_from_settings(single, multiple)?
    } else { Vec::new() };
    let operators: Vec<ConfiguredOperator> = match named {
        Some(value) => {
            let rows: Vec<ConfiguredOperator> = serde_json::from_str(&value)
                .map_err(|_| "UEC_COMMUNITY_OPERATORS must be a JSON array of id, label and token objects".to_string())?;
            if rows.is_empty() || rows.len() > 32 { return Err("configure 1 to 32 named operator credentials".into()); }
            rows
        },
        None => Vec::new(),
    };
    for (index, operator) in operators.iter().enumerate() {
        if operator.id.is_empty() || operator.id.len() > 64 || !operator.id.as_bytes()[0].is_ascii_alphanumeric()
            || !operator.id.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
            || operator.label.trim().is_empty() || operator.label.chars().count() > 80 || operator.label.chars().any(char::is_control)
            || !(32..=512).contains(&operator.token.len())
            || operator.public_name.as_ref().is_some_and(|name| !valid_public_username(name) || name.trim()!=name) {
            return Err("named operators need a stable 1 to 64 character ID, a 1 to 80 character label and a 32 to 512 byte token".into());
        }
        for other in &operators[..index] {
            if (other.id == operator.id && (other.label != operator.label || other.public_name != operator.public_name))
                || (other.token == operator.token && other.id != operator.id) {
                return Err("named operator credentials have conflicting identities".into());
            }
        }
        tokens.push(operator.token.clone());
    }
    tokens.sort(); tokens.dedup();
    if tokens.is_empty() || tokens.len() > 32 { return Err("configure 1 to 32 distinct community operator tokens".into()); }
    Ok((tokens, operators))
}
fn operator_ok(config: &CommunityConfig, headers: &HeaderMap) -> bool {
    let Some(got) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
    else {
        return false;
    };
    // Compare every configured token, without stopping at its position in the
    // list. Invalid credentials retain the existing generic failure response.
    config.operator_tokens.iter().fold(false, |accepted, expected| {
        constant_time_eq(expected.as_bytes(), got.as_bytes()) | accepted
    })
}
fn operator_identity(config: &CommunityConfig, headers: &HeaderMap) -> Option<OperatorIdentity> {
    if !operator_ok(config, headers) { return None; }
    let token = headers.get(axum::http::header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")?;
    let mut matched = None;
    for operator in &config.operators {
        if constant_time_eq(operator.token.as_bytes(), token.as_bytes()) {
            matched = Some(OperatorIdentity { id: Some(operator.id.clone()), label: operator.label.clone(), posting_enabled:operator.public_name.is_some(), public_name:operator.public_name.clone() });
        }
    }
    Some(matched.unwrap_or_else(|| OperatorIdentity { id: None, label: "Legacy operator".into(), posting_enabled:false, public_name:None }))
}
async fn record_operator_event(tx: &tokio_postgres::Transaction<'_>, submission: Uuid, action: &str, reason: &str,
    release: Option<&str>, source: Option<Uuid>, actor: &OperatorIdentity) -> Result<(), tokio_postgres::Error> {
    let label = actor.id.as_ref().map(|_| actor.label.as_str());
    tx.execute("INSERT INTO uec.community_submission_events(submission_id,action,reason_code,actor_role,release_id,source_record_id,operator_id,operator_label,occurred_at) VALUES($1,$2,$3,'operator',$4,$5,$6,$7,clock_timestamp())",
        &[&submission,&action,&reason,&release,&source,&actor.id,&label]).await?;
    Ok(())
}
async fn pool(state: &ApiState) -> Result<deadpool_postgres::Client, Response> {
    state
        .community_database
        .as_ref()
        .ok_or_else(unavailable)?
        .get()
        .await
        .map_err(|_| unavailable())
}

/// Apply the bounded retention policy inside the same transaction as a write.
/// This gives an active intake an enforcement opportunity without pretending
/// that it replaces the separately required idle maintenance caller.
async fn expire_retained_data(
    tx: &tokio_postgres::Transaction<'_>,
    retention_days: i64,
) -> Result<(u64, u64, u64), ()> {
    let contacts = tx
        .execute(
            "DELETE FROM uec.community_submission_contacts WHERE expires_at <= now()",
            &[],
        )
        .await
        .map_err(|_| ())?;
    let old_contacts = tx
        .execute(
            "DELETE FROM uec.community_submission_contacts c USING uec.community_submissions s WHERE c.submission_id=s.submission_id AND c.expires_at IS NOT NULL AND s.created_at<now()-($1::bigint*interval '1 day')",
            &[&retention_days],
        )
        .await
        .map_err(|_| ())?;
    let receipts = tx
        .execute(
            "UPDATE uec.community_submissions SET receipt_secret_sha256=NULL WHERE receipt_secret_sha256 IS NOT NULL AND receipt_expires_at<=now()",
            &[],
        )
        .await
        .map_err(|_| ())?;
    tx.execute(
        "INSERT INTO uec.community_submission_events(submission_id,action,reason_code,actor_role) SELECT submission_id,'expire','retention_expired','system' FROM uec.community_submissions WHERE created_at<now()-($1::bigint*interval '1 day') AND claim<>'{}'::jsonb",
        &[&retention_days],
    )
    .await
    .map_err(|_| ())?;
    let submissions = tx
        .execute(
            "UPDATE uec.community_submissions s SET status=CASE WHEN s.status NOT IN ('restricted','removed') AND EXISTS(SELECT 1 FROM uec.community_submission_contacts contact WHERE contact.submission_id=s.submission_id AND contact.expires_at IS NULL AND contact.email_updates) THEN s.status WHEN s.status='published' AND EXISTS(SELECT 1 FROM uec.community_contributions c WHERE c.submission_id=s.submission_id AND c.state='published') THEN 'published' ELSE 'removed' END,claim='{}'::jsonb,receipt_secret_sha256=NULL,linked_source_record_id=NULL,linked_release_id=NULL,updated_at=now() WHERE created_at<now()-($1::bigint*interval '1 day') AND claim<>'{}'::jsonb",
            &[&retention_days],
        )
        .await
        .map_err(|_| ())?;
    Ok((contacts + old_contacts, receipts, submissions))
}

/// A runtime-safe availability signal for the public client. It intentionally
/// says nothing about queue capacity, operator configuration, or public claim
/// publication; submission itself remains the authoritative admission check.
async fn capabilities(Extension(cs): Extension<CommunityState>) -> Response {
    if !cs.config.enabled {
        return disabled();
    }
    let mut capabilities = json!({
        "enabled": true,
        "bug_reports_enabled": true,
        "replies_enabled": cs.config.public_enabled,
        "reports_enabled": cs.config.public_enabled,
        "types": ["facility", "general", "evidence", "correction", "duplicate", "privacy_removal"]
    });
    if cs.config.subscriptions_enabled { capabilities["thread_updates_enabled"] = json!(true); }
    if cs.config.email.is_some() {
        capabilities["email_updates_enabled"] = json!(true);
    }
    Json(capabilities).into_response()
}

async fn create_submission(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    body: Result<Json<SubmissionInput>, JsonRejection>,
) -> Response {
    if !cs.config.enabled { return disabled(); }
    let Ok(Json(input)) = body else { return bad("request body is invalid or too large"); };
    store_submission(api,cs,input,None).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ModeratorSubmissionInput { request_id:Uuid, submission:SubmissionInput }
struct ModeratorSubmission { request_id:Uuid, actor:OperatorIdentity, fingerprint:String }

async fn create_moderator_submission(
    State(api):State<ApiState>,Extension(cs):Extension<CommunityState>,headers:HeaderMap,
    body:Result<Json<ModeratorSubmissionInput>,JsonRejection>,
)->Response {
    if !cs.config.enabled || !cs.config.public_enabled { return disabled(); }
    let Some(actor)=operator_identity(&cs.config,&headers).filter(|actor|actor.posting_enabled) else {return disabled()};
    let Ok(Json(mut request))=body else{return bad("moderator post request is invalid")};
    if !matches!(request.submission.kind.as_str(),"general"|"facility"|"evidence"|"reply") {return bad("choose a public post or reply type")}
    if request.submission.public_username.as_ref().is_some_and(|name|Some(name)!=actor.public_name.as_ref()) {
        return bad("moderator posts use the configured public author name")
    }
    request.submission.public_username=actor.public_name.clone();
    let claim=match restricted_claim(&request.submission){Ok(value)=>value,Err(_)=>return unavailable()};
    // Do not retain a digest of the private email address. Exact retries compare
    // any supplied address against the separately retained contact below.
    let mut retry_fields=json!([request.request_id,actor.id,claim,request.submission.email_updates,request.submission.thread_updates,request.submission.email_locale,request.submission.contact_email.is_some()]);
    // Preserve existing request fingerprints for clients using the old consent
    // contract, while binding any new lifetime permission into exact retries.
    if let Some(version)=request.submission.email_consent_version.as_ref() {
        retry_fields.as_array_mut().expect("retry fields are an array").push(json!(version));
    }
    let fingerprint=digest(retry_fields.to_string().as_bytes());
    let author=ModeratorSubmission{request_id:request.request_id,actor,fingerprint};
    store_submission(api,cs,request.submission,Some(author)).await
}

async fn store_submission(api:ApiState,cs:CommunityState,input:SubmissionInput,author:Option<ModeratorSubmission>)->Response {
    if !cs.config.enabled {
        return disabled();
    }
    if let Err(message) = validate(&input) {
        return bad(message);
    }
    if matches!(input.kind.as_str(),"reply"|"report") && !cs.config.public_enabled { return disabled(); }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    if tx
        .query_one("SELECT pg_advisory_xact_lock(638217, 4)", &[])
        .await
        .is_err()
    {
        return unavailable();
    }
    if let Some(author)=&author {
        let previous=tx.query_opt("SELECT s.status,s.moderator_operator_id,s.moderator_request_sha256::text,s.claim<>'{}'::jsonb,c.email FROM uec.community_submissions s LEFT JOIN uec.community_submission_contacts c ON c.submission_id=s.submission_id AND (c.expires_at IS NULL OR c.expires_at>now()) WHERE s.submission_id=$1 FOR UPDATE OF s",&[&author.request_id]).await;
        match previous {
            Ok(Some(previous))=>{
                let contact:Option<String>=previous.get(4);
                let same_contact=match (&input.contact_email,&contact){(None,None)=>true,(Some(got),Some(stored))=>constant_time_eq(got.as_bytes(),stored.as_bytes()),_=>false};
                if previous.get::<_,Option<String>>(1)!=author.actor.id || previous.get::<_,Option<String>>(2).as_deref()!=Some(author.fingerprint.as_str())
                    || !previous.get::<_,bool>(3) || matches!(previous.get::<_,&str>(0),"removed"|"restricted") || !same_contact {return revisions::request_conflict()}
                let token=match revisions::current_token(&tx,author.request_id).await{Ok(token)=>token,Err(_)=>return unavailable()};
                let status:String=previous.get(0);
                if tx.commit().await.is_err(){return unavailable()}
                return Json(json!({"submission_id":author.request_id,"status":status,"review_token":token})).into_response()
            },Ok(None)=>{},Err(_)=>return unavailable(),
        }
    }
    if input.kind == "reply" {
        match tx.query_opt(publications::ELIGIBLE_ROOT, &[&input.parent_contribution_id]).await {
            Ok(Some(parent)) => {
                match references::available(&api,parent.get(1),parent.get(2)).await {
                    Ok(true)=>{},Ok(false)=>return bad("choose an available community thread"),Err(())=>return unavailable(),
                }
                if parent.get::<_,bool>(4) {return v2_error(StatusCode::CONFLICT,"community_thread_closed","this thread is closed to new replies")}
            },
            Ok(None) => return bad("choose an available community thread"),
            Err(_) => return unavailable(),
        }
    }
    if input.kind == "report" {
        match tx.query_opt("SELECT contribution_id,target_facility_id,target_source_record_id FROM uec.community_contributions WHERE contribution_id=$1 AND uec.community_contribution_retained(contribution_id) FOR SHARE", &[&input.target_contribution_id]).await {
            Ok(Some(target)) => match references::available(&api,target.get(1),target.get(2)).await {
                Ok(true)=>{},Ok(false)=>return bad("choose an available community contribution"),Err(())=>return unavailable(),
            }, Ok(None) => return bad("choose an available community contribution"), Err(_) => return unavailable(),
        }
    }
    if expire_retained_data(&tx, cs.config.retention_days)
        .await
        .is_err()
    {
        return unavailable();
    }
    if operations::record_cleanup(&tx,None).await.is_err() { return unavailable(); }
    let counts_sql = if cs.config.secure.enabled {
        "SELECT sum(daily)::bigint, sum(pending)::bigint FROM (
          SELECT count(*) FILTER (WHERE created_at >= current_date) AS daily,
                 count(*) FILTER (WHERE status IN ('received','held')) AS pending
          FROM uec.community_submissions
          UNION ALL
          SELECT count(*) FILTER (WHERE created_at >= current_date),
                 count(*) FILTER (WHERE status IN ('received','in_review','needs_information') AND expires_at>now())
          FROM uec.community_secure_inboxes) counts"
    } else {
        "SELECT count(*) FILTER (WHERE created_at >= current_date)::bigint, count(*) FILTER (WHERE status IN ('received','held'))::bigint FROM uec.community_submissions"
    };
    let counts = tx.query_one(counts_sql, &[]).await;
    let Ok(counts) = counts else {
        return unavailable();
    };
    if counts.get::<_, i64>(0) >= cs.config.daily_intake_cap
        || counts.get::<_, i64>(1) >= cs.config.pending_cap
    {
        return (StatusCode::TOO_MANY_REQUESTS, Json(json!({"error":{"code":"community_intake_limited","message":"community intake is temporarily at capacity"}}))).into_response();
    }
    let submission_id = author.as_ref().map(|author|author.request_id).unwrap_or_else(Uuid::new_v4);
    let receipt = Uuid::new_v4().to_string();
    let receipt_hash = author.is_none().then(||digest(receipt.as_bytes()));
    let claim = match restricted_claim(&input) {
        Ok(v) => v,
        Err(_) => return unavailable(),
    };
    let claim_text = claim.to_string();
    let operator_id=author.as_ref().and_then(|author|author.actor.id.as_deref());
    let fingerprint=author.as_ref().map(|author|author.fingerprint.as_str());
    let insert = tx.execute("INSERT INTO uec.community_submissions(submission_id,kind,status,claim,receipt_secret_sha256,receipt_expires_at,moderator_operator_id,moderator_request_sha256) VALUES($1,$2,'received',$3::text::jsonb,$4,now()+($5::bigint*interval '1 day'),$6,$7)", &[&submission_id,&input.kind,&claim_text,&receipt_hash,&cs.config.receipt_days,&operator_id,&fingerprint]).await;
    if let Err(error)=insert {
        return intake_unavailable("insert",Some(&error));
    }
    if let Some(address) = input.contact_email.as_deref() {
        let stored = if cs.config.email.is_some() {
            tx.execute("INSERT INTO uec.community_submission_contacts(submission_id,email,expires_at,email_updates,consent_version) VALUES($1,$2,CASE WHEN $5::text='until-opt-out-v1' THEN NULL ELSE now()+($3::bigint*interval '1 day') END,$4,COALESCE($5::text,'legacy-180-day-v1'))", &[&submission_id,&address,&cs.config.contact_retention_days,&input.email_updates,&input.email_consent_version]).await
        } else {
            tx.execute("INSERT INTO uec.community_submission_contacts(submission_id,email,expires_at) VALUES($1,$2,now()+($3::bigint*interval '1 day'))", &[&submission_id,&address,&cs.config.contact_retention_days]).await
        };
        if stored.is_err() { return unavailable(); }
    }
    if let Some(config) = &cs.config.email {
        if input.email_updates && author.is_none() {
            // Keep the cleartext tracking link in the restricted outbox only until delivery.
            let confirmation = config.confirmation(submission_id, &receipt);
            if email::enqueue(&tx, Uuid::new_v4(), submission_id, "status_update", Some(&confirmation)).await.is_err() {
                return unavailable();
            }
        }
        if author.is_none() && email::enqueue(&tx, Uuid::new_v4(), submission_id, "reviewer_alert", None).await.is_err() {
            return unavailable();
        }
    }
    if input.thread_updates {
        if !cs.config.subscriptions_enabled { return bad("thread updates are unavailable"); }
        match subscriptions::enroll(&tx, submission_id, input.parent_contribution_id, input.contact_email.as_deref().unwrap_or(""), input.email_locale.as_deref().unwrap_or("en")).await {
            Ok(true) => {}, Ok(false) => return (StatusCode::TOO_MANY_REQUESTS, Json(json!({"error":{"code":"community_intake_limited"}}))).into_response(), Err(_) => return unavailable(),
        }
    }
    let recorded=if let Some(author)=&author { record_operator_event(&tx,submission_id,"received","intake_received",None,None,&author.actor).await.map(|_|()) }
        else { tx.execute("INSERT INTO uec.community_submission_events(submission_id,action,reason_code,actor_role) VALUES($1,'received','intake_received','system')", &[&submission_id]).await.map(|_|()) };
    if recorded.is_err(){return unavailable()}
    let review_token=if author.is_some(){match revisions::current_token(&tx,submission_id).await{Ok(token)=>Some(token),Err(_)=>return unavailable()}}else{None};
    if tx.commit().await.is_err(){return unavailable()}
    if let Some(config) = &cs.config.email {
        config.wake_worker();
    }
    if let Some(review_token)=review_token {
        return (StatusCode::CREATED,Json(json!({"submission_id":submission_id,"status":"received","review_token":review_token}))).into_response()
    }
    (
        StatusCode::CREATED,
        Json(if input.thread_updates {json!({"submission_id":submission_id,"receipt_secret":receipt,"status":"received","thread_updates_pending":true})} else {json!({"submission_id":submission_id,"receipt_secret":receipt,"status":"received"})}),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReceiptRequest {
    submission_id: Uuid,
    receipt_secret: String,
}
async fn submission_status(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    body: Result<Json<ReceiptRequest>, JsonRejection>,
) -> Response {
    if !cs.config.enabled {
        return disabled();
    }
    let Ok(Json(req)) = body else {
        return receipt_not_found();
    };
    if req.receipt_secret.len() > 80 {
        return receipt_not_found();
    }
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let row = client.query_opt("SELECT status, receipt_secret_sha256, receipt_expires_at, linked_source_record_id, linked_release_id FROM uec.community_submissions WHERE submission_id=$1", &[&req.submission_id]).await;
    let Ok(Some(row)) = row else {
        return receipt_not_found();
    };
    let status: String = row.get(0);
    let expected: Option<String> = row.get(1);
    let expires: chrono::DateTime<Utc> = row.get(2);
    if expires <= Utc::now()
        || expected.as_deref().is_none_or(|hash| {
            !constant_time_eq(
                hash.as_bytes(),
                digest(req.receipt_secret.as_bytes()).as_bytes(),
            )
        })
    {
        return receipt_not_found();
    }
    let mut body = json!({"submission_id":req.submission_id,"status":status});
    if cs.config.public_enabled && status == "published" {
        if let Ok(Some(publication)) = client.query_opt("SELECT COALESCE(c.parent_contribution_id,c.contribution_id),c.target_facility_id,c.target_source_record_id FROM uec.community_contributions c WHERE c.submission_id=$1 AND uec.community_contribution_retained(c.contribution_id)", &[&req.submission_id]).await {
            // This link still opens through the public endpoint's live eligibility check.
            if matches!(references::available(&api,publication.get(1),publication.get(2)).await,Ok(true)) {
                body["public_contribution_url"] = json!(format!("#/community/contributions/{}", publication.get::<_,Uuid>(0)));
            }
        }
        let source: Option<Uuid> = row.get(3);
        let release: Option<String> = row.get(4);
        if let (Some(source), Some(release)) = (source, release) {
            if let Some(claim) = eligible_claim(&client, req.submission_id, &source, &release).await
            {
                body["public_record_url"] = json!(claim.public_record_url);
            }
        }
    }
    Json(body).into_response()
}
fn receipt_not_found() -> Response {
    v2_error(
        StatusCode::NOT_FOUND,
        "community_receipt_not_found",
        "submission status unavailable",
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Disposition {
    action: String,
    reason_code: String,
    expected_review_token: Option<String>,
    community_record_id: Option<Uuid>,
    release_id: Option<String>,
}
fn allowed_reason(reason: &str) -> bool {
    [
        "privacy",
        "abuse",
        "duplicate",
        "out_of_scope",
        "eligible",
        "other",
        "privacy_screened",
        "insufficient_information",
        "duplicate_claim",
        "abuse_or_targeting",
        "privacy_or_safety_concern",
        "operator_review",
        "eligible_existing_community_record",
        "removed_by_request",
    ]
    .contains(&reason)
}
async fn disposition(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<Disposition>, JsonRejection>,
) -> Response {
    if !cs.config.enabled {
        return disabled();
    }
    let Some(actor) = operator_identity(&cs.config, &headers) else { return disabled(); };
    let Ok(Path(id)) = path else {
        return bad("submission ID is invalid");
    };
    let Ok(Json(d)) = body else {
        return bad("disposition body is invalid or too large");
    };
    if !allowed_reason(&d.reason_code) {
        return bad("reason_code is invalid");
    }
    if ![
        "hold",
        "screen",
        "reject",
        "restrict",
        "remove",
        "link_community",
        "resolve",
        "reopen",
    ]
    .contains(&d.action.as_str())
    {
        return bad("action is invalid");
    }
    if (d.action == "link_community") != (d.community_record_id.is_some() && d.release_id.is_some())
    {
        return bad("link_community requires community_record_id and release_id");
    }
    if d.release_id.as_ref().is_some_and(|v| {
        v.is_empty()
            || v.len() > 160
            || !v
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    }) {
        return bad("release_id is invalid");
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    let current = tx
        .query_opt(
            "SELECT status,kind FROM uec.community_submissions WHERE submission_id=$1 FOR UPDATE",
            &[&id],
        )
        .await;
    let Ok(Some(row)) = current else {
        return receipt_not_found();
    };
    let old: String = row.get(0);
    let kind: String = row.get(1);
    if !matches!(d.action.as_str(),"restrict"|"remove") {
        let current=match revisions::current_token(&tx,id).await{Ok(value)=>value,Err(_)=>return unavailable()};
        if let Err(response)=revisions::check(d.expected_review_token.as_deref(),&current){return response}
    }
    if (matches!(d.action.as_str(),"resolve"|"reopen") && kind!="report")
        || (kind=="report" && matches!(d.action.as_str(),"screen"|"link_community")) {
        return bad("reports remain private and use resolve or reopen decisions");
    }
    if d.action=="reopen" && old!="resolved" { return bad("only a resolved report can be reopened"); }
    if d.action=="resolve" && !matches!(old.as_str(),"received"|"held"|"resolved"|"rejected") { return bad("only a retained report can be resolved"); }
    if old == "removed" || (old == "restricted" && d.action != "remove") {
        return bad("restricted submissions cannot be changed through ordinary disposition");
    }
    if d.action == "link_community" && matches!(kind.as_str(), "privacy_removal" | "bug" | "reply" | "general") {
        return bad(
            "privacy removal requests and bug reports remain private and cannot be linked to public claims",
        );
    }
    if d.action == "link_community" && old != "screened" {
        return bad("submission must pass privacy screening before it can be linked");
    }
    let status = match d.action.as_str() {
        "hold" => "held",
        "screen" => "screened",
        "reject" => "rejected",
        "restrict" => "restricted",
        "remove" => "removed",
        "link_community" => "published",
        "resolve" => "resolved",
        "reopen" => "received",
        _ => unreachable!(),
    };
    if d.action == "link_community" {
        let source = d.community_record_id.unwrap();
        let release = d.release_id.as_ref().unwrap();
        let eligible=tx.query_opt("SELECT 1 FROM uec.map_facilities_public_discovery_read_model p JOIN uec.releases r ON r.release_id=p.release_id AND r.profile='community' AND r.status='promoted' AND r.test_only IS NOT TRUE JOIN uec.public_discovery_read_models m ON m.release_id=r.release_id JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=m.manifest_sha256 WHERE p.source_record_id=$1 AND p.release_id=$2 AND p.provenance_origin_type='user_submitted' AND p.factual_review_status='unreviewed' AND p.privacy_screening_status='passed' AND p.maintainer_approval='pending' LIMIT 1",&[&source,&release]).await;
        if !matches!(eligible, Ok(Some(_))) {
            return bad("record must already be eligible in the selected community release");
        }
        if tx.execute("UPDATE uec.community_submissions SET status=$2,updated_at=now(),linked_source_record_id=$3,linked_release_id=$4 WHERE submission_id=$1",&[&id,&status,&source,&release]).await.is_err(){return unavailable()}
    } else {
        if d.action=="restrict" || d.action=="remove" {
            // Revoke links before removing submitted content. The exceptional
            // action explicitly deletes sensitive claim/contact data.
            if tx.execute("UPDATE uec.community_submissions SET status=$2,updated_at=now(),claim='{}'::jsonb,receipt_secret_sha256=NULL,linked_source_record_id=NULL,linked_release_id=NULL WHERE submission_id=$1",&[&id,&status]).await.is_err() || tx.execute("DELETE FROM uec.community_submission_contacts WHERE submission_id=$1",&[&id]).await.is_err(){return unavailable()}
        } else if tx.execute("UPDATE uec.community_submissions SET status=$2,updated_at=clock_timestamp() WHERE submission_id=$1",&[&id,&status]).await.is_err(){return unavailable()}
    }
    if cs.config.email.is_some() && old != status {
        if let Some(message) = email::status_message(status) {
            if email::enqueue(&tx, Uuid::new_v4(), id, "status_update", Some(message)).await.is_err() {
                return unavailable();
            }
        }
    }
    if record_operator_event(&tx,id,&d.action,&d.reason_code,d.release_id.as_deref(),d.community_record_id,&actor).await.is_err(){return unavailable()}
    let review_token=match revisions::current_token(&tx,id).await{Ok(value)=>value,Err(_)=>return unavailable()};
    if tx.commit().await.is_err(){return unavailable()}
    if let Some(config) = &cs.config.email {
        config.wake_worker();
    }
    Json(json!({"submission_id":id,"status":status,"review_token":review_token})).into_response()
}

/// Explicit bounded retention maintenance. Returns aggregate counts only; it
/// clears expired contact/payload data, nulls receipt hashes, and keeps a
/// minimal tombstone plus payload-free decision history.
async fn maintenance(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    headers: HeaderMap,
) -> Response {
    if !cs.config.enabled || !operator_ok(&cs.config, &headers) {
        return disabled();
    }
    let Ok(mut client) = pool(&api).await else {
        return unavailable();
    };
    let Ok(tx) = client.transaction().await else {
        return unavailable();
    };
    if subscriptions::maintenance_cleanup(&tx).await.is_err() { return unavailable(); }
    let Ok((contacts_expired, receipts_expired, submissions_expired)) =
        expire_retained_data(&tx, cs.config.retention_days).await
    else {
        return unavailable();
    };
    if operations::record_cleanup(&tx,Some((contacts_expired,receipts_expired,submissions_expired))).await.is_err() { return unavailable(); }
    if tx.commit().await.is_err() {
        return unavailable();
    }
    Json(json!({"contacts_expired":contacts_expired,"receipts_expired":receipts_expired,"submissions_expired":submissions_expired})).into_response()
}

#[derive(Deserialize)]
struct PublicQuery {
    profile: Option<String>,
    release_id: Option<String>,
}
#[derive(Serialize)]
struct PublicClaim {
    submission_id: Uuid,
    kind: String,
    record_id: Uuid,
    release_id: String,
    public_record_url: String,
    origin: &'static str,
    factual_review_status: &'static str,
    project_approval: &'static str,
    warning: &'static str,
}
async fn eligible_claim(
    client: &deadpool_postgres::Client,
    id: Uuid,
    source: &Uuid,
    release: &str,
) -> Option<PublicClaim> {
    let row=client.query_opt("SELECT p.facility_id FROM uec.community_submissions s JOIN uec.map_facilities_public_discovery_read_model p ON p.source_record_id=s.linked_source_record_id AND p.release_id=s.linked_release_id JOIN uec.releases r ON r.release_id=p.release_id AND r.profile='community' AND r.status='promoted' AND r.test_only IS NOT TRUE JOIN uec.public_discovery_read_models m ON m.release_id=r.release_id JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=m.manifest_sha256 WHERE s.submission_id=$1 AND s.status='published' AND s.linked_source_record_id=$2 AND s.linked_release_id=$3 AND p.provenance_origin_type='user_submitted' AND p.factual_review_status='unreviewed' AND p.privacy_screening_status='passed' AND p.maintainer_approval='pending' LIMIT 1",&[&id,source,&release]).await.ok()??;
    let facility: Uuid = row.get(0);
    let kind = client
        .query_one(
            "SELECT kind FROM uec.community_submissions WHERE submission_id=$1",
            &[&id],
        )
        .await
        .ok()?
        .get::<_, String>(0);
    Some(PublicClaim {
        submission_id: id,
        kind,
        record_id: facility,
        release_id: release.to_owned(),
        public_record_url: format!(
            "/api/v2/locations/{facility}?profile=community&release_id={release}"
        ),
        origin: "community-submitted",
        factual_review_status: "unreviewed",
        project_approval: "not-approved",
        warning: WARNING,
    })
}
fn valid_public_query(q: &PublicQuery) -> bool {
    q.profile.as_deref() == Some("community")
        && q.release_id.as_ref().is_some_and(|r| {
            !r.is_empty()
                && r.len() <= 160
                && r.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
}
async fn public_claims(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    query: Result<Query<PublicQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(q)) = query else {
        return bad("query parameters are invalid");
    };
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    };
    if !valid_public_query(&q) {
        return bad("profile=community and a release_id are required");
    }
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let release = q.release_id.unwrap();
    let ids=client.query("SELECT s.submission_id,s.linked_source_record_id FROM uec.community_submissions s WHERE s.status='published' AND s.linked_release_id=$1 ORDER BY s.updated_at,s.submission_id LIMIT 501",&[&release]).await;
    let Ok(ids) = ids else { return unavailable() };
    // This pilot intentionally caps the full linked candidate set at 500.
    // Fail closed instead of returning an incomplete list or count.
    if ids.len() > 500 {
        return unavailable();
    }
    let mut claims = Vec::new();
    for row in &ids {
        let id: Uuid = row.get(0);
        let source: Option<Uuid> = row.get(1);
        if let Some(source) = source {
            if let Some(c) = eligible_claim(&client, id, &source, &release).await {
                claims.push(c)
            }
        }
    }
    let count = claims.len();
    Json(json!({"claims":claims,"claim_count":count,"warning":WARNING})).into_response()
}
async fn public_claim(
    State(api): State<ApiState>,
    Extension(cs): Extension<CommunityState>,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<PublicQuery>, QueryRejection>,
) -> Response {
    let Ok(Path(id)) = path else {
        return receipt_not_found();
    };
    let Ok(Query(q)) = query else {
        return bad("query parameters are invalid");
    };
    if !cs.config.enabled || !cs.config.public_enabled {
        return disabled();
    };
    if !valid_public_query(&q) {
        return bad("profile=community and a release_id are required");
    }
    let Ok(client) = pool(&api).await else {
        return unavailable();
    };
    let release = q.release_id.unwrap();
    let row=client.query_opt("SELECT linked_source_record_id FROM uec.community_submissions WHERE submission_id=$1 AND status='published' AND linked_release_id=$2",&[&id,&release]).await;
    let Ok(Some(row)) = row else {
        return receipt_not_found();
    };
    let source: Option<Uuid> = row.get(0);
    let Some(source) = source else {
        return receipt_not_found();
    };
    match eligible_claim(&client, id, &source, &release).await {
        Some(c) => Json(json!(c)).into_response(),
        None => receipt_not_found(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(kind: &str) -> SubmissionInput {
        SubmissionInput {
            kind: kind.into(),
            target_contribution_id: None,
            report_reason: None,
            target_record_id: None,
            parent_contribution_id: None,
            public_username: None,
            duplicate_record_id: None,
            label: None,
            country_code: None,
            locality: None,
            claimed_activity: (kind == "facility").then(|| "unclassified".into()),
            location_text: None,
            claimed_latitude: None,
            claimed_longitude: None,
            claimed_precision: None,
            location_input_method: None,
            source_url: None,
            title: None,
            source_urls: Vec::new(),
            publication_consent: false,
            private_note: None,
            observed_on: None,
            description: None,
            expected_behavior: None,
            reproduction_steps: None,
            page_url: None,
            contact_email: None,
            email_updates: false,
            email_consent_version: None,
            thread_updates: false,
            email_locale: None,
            consent: true,
        }
    }

    #[test]
    fn general_posts_require_text_and_cannot_smuggle_a_facility_anchor() {
        let mut post:SubmissionInput=serde_json::from_value(json!({"kind":"general","title":"Synthetic question","description":"Synthetic idea","country_code":"FR","publication_consent":true,"consent":true})).unwrap();
        assert!(validate(&post).is_ok());
        post.target_record_id=Some(Uuid::new_v4());assert!(validate(&post).is_err());post.target_record_id=None;
        post.observed_on=Some("2026-01-01".into());assert!(validate(&post).is_err());post.observed_on=None;
        post.title=None;assert!(validate(&post).is_err());
        assert!(CommunityConfig::local_pilot(true,180,180,180,200,2000,"x".repeat(40)).is_ok());
    }

    #[test]
    fn reports_are_private_bounded_and_cannot_smuggle_public_fields() {
        let mut report=sample("report");
        report.target_contribution_id=Some(Uuid::new_v4());
        report.report_reason=Some("privacy".into());
        report.description=Some("Synthetic private report explanation".into());
        assert!(validate(&report).is_ok());
        report.publication_consent=true;
        assert!(validate(&report).is_err());report.publication_consent=false;
        report.public_username=Some("Proposed public author".into());
        assert!(validate(&report).is_err());report.public_username=None;
        report.report_reason=Some("unsupported".into());
        assert!(validate(&report).is_err());report.report_reason=Some("other".into());
        report.source_url=Some("https://example.test/private".into());
        assert!(validate(&report).is_err());report.source_url=None;
        report.description=Some("x".repeat(2001));
        assert!(validate(&report).is_err());report.description=Some("Synthetic report".into());
        report.contact_email=Some("synthetic@example.test".into());report.email_updates=true;
        let claim=restricted_claim(&report).unwrap();
        assert!(claim.get("contact_email").is_none());assert!(claim.get("email_updates").is_none());
        report.kind="facility".into();report.label=Some("Synthetic facility".into());report.claimed_activity=Some("unclassified".into());
        assert!(validate(&report).is_err());
    }
    #[test]
    fn rejects_credentials_and_malformed_urls() {
        assert!(!valid_url("file:///etc/passwd"));
        assert!(!valid_url("https://user:secret@example.org/x"));
        assert!(!valid_url("https://example.org:invalid"));
        assert!(!valid_url("https://example.org:80:90/path"));
        assert!(!valid_url("https://example.org/has space"));
        assert!(valid_url("https://example.org/evidence"));
        assert!(valid_url("https://[2001:db8::1]:443/evidence"));
    }

    #[test]
    fn bug_reports_validate_and_keep_their_four_fields_private() {
        let mut report = sample("bug");
        assert!(validate(&report).is_err());
        report.description = Some("Synthetic interface issue".into());
        report.reproduction_steps = Some("Open the synthetic page".into());
        report.expected_behavior = Some("Expected synthetic result".into());
        report.page_url = Some("https://example.test/map".into());
        assert!(validate(&report).is_ok());
        let claim = restricted_claim(&report).unwrap();
        assert_eq!(claim["kind"], "bug");
        assert_eq!(claim["reproduction_steps"], "Open the synthetic page");
        assert_eq!(claim["expected_behavior"], "Expected synthetic result");
        assert_eq!(claim["page_url"], "https://example.test/map");
        assert!(claim.get("contact_email").is_none());
        report.page_url = Some("https://user:secret@example.test".into());
        assert!(validate(&report).is_err());
        report.page_url = None;
        report.expected_behavior = Some("x".repeat(1001));
        assert!(validate(&report).is_err());
        report.expected_behavior = None;
        report.kind = "facility".into();
        report.label = Some("Synthetic facility".into());
        assert!(validate(&report).is_err());
    }
    #[test]
    fn location_pairs_ranges_and_manual_pin_are_strict() {
        let mut x = sample("facility");
        x.label = Some("Synthetic facility".into());
        x.country_code = Some("DK".into());
        x.source_url = Some("https://example.org/source".into());
        x.claimed_latitude = Some(56.0);
        x.location_input_method = Some("manual_pin".into());
        assert!(validate(&x).is_err());
        x.claimed_longitude = Some(10.0);
        x.claimed_precision = Some("exact".into());
        assert!(validate(&x).is_ok());
        x.claimed_longitude = Some(181.0);
        assert!(validate(&x).is_err());
    }
    #[test]
    fn restricted_claim_omits_absent_fields_and_contact_but_keeps_precision() {
        let mut x = sample("facility");
        x.claimed_precision = Some("unmapped".into());
        x.contact_email = Some("synthetic@example.org".into());
        x.email_updates = true;
        let claim = restricted_claim(&x).expect("serializes claim");
        let fields = claim.as_object().expect("claim object");
        assert!(!fields.contains_key("label"));
        assert!(!fields.contains_key("contact_email"));
        assert!(!fields.contains_key("email_updates"));
        assert_eq!(
            fields.get("claimed_precision").and_then(Value::as_str),
            Some("unmapped")
        );
        assert_eq!(fields.get("consent").and_then(Value::as_bool), Some(true));
    }
    #[test]
    fn unmapped_precision_is_allowed_without_coordinates_only() {
        let mut x = sample("facility");
        x.label = Some("Synthetic facility".into());
        x.country_code = Some("DK".into());
        x.source_url = Some("https://example.org/source".into());
        x.claimed_precision = Some("unmapped".into());
        assert!(validate(&x).is_ok());

        x.claimed_latitude = Some(56.0);
        x.claimed_longitude = Some(10.0);
        assert!(validate(&x).is_err());

        x.claimed_precision = Some("coarse".into());
        assert!(validate(&x).is_ok());
    }
    #[test]
    fn all_submission_kinds_require_their_type_specific_fields() {
        let mut x = sample("facility");
        assert!(validate(&x).is_err());
        x.label = Some("Synthetic".into());
        x.country_code = Some("DK".into());
        x.source_url = Some("https://example.org".into());
        assert!(validate(&x).is_ok());
        let mut e = sample("evidence");
        e.target_record_id = Some(Uuid::nil());
        assert!(validate(&e).is_err());
        e.description = Some("Synthetic context without a source link".into());
        assert!(validate(&e).is_ok());
        e.description = None;
        e.source_url = Some("https://example.org/evidence".into());
        assert!(validate(&e).is_ok());
        let mut c = sample("correction");
        c.target_record_id = Some(Uuid::nil());
        c.description = Some("Synthetic correction".into());
        assert!(validate(&c).is_ok());
        let mut d = sample("duplicate");
        d.target_record_id = Some(Uuid::nil());
        d.duplicate_record_id = Some(Uuid::nil());
        assert!(validate(&d).is_err());
        d.duplicate_record_id = Some(Uuid::from_u128(2));
        assert!(validate(&d).is_ok());
        let mut p = sample("privacy_removal");
        p.target_record_id = Some(Uuid::nil());
        p.description = Some("Synthetic request".into());
        assert!(validate(&p).is_ok());
    }
    #[test]
    fn facility_country_and_source_are_optional_but_supplied_values_are_checked() {
        let mut x = sample("facility");
        x.label = Some("Synthetic facility".into());
        assert!(validate(&x).is_ok());

        x.country_code = Some("unknown".into());
        assert!(validate(&x).is_ok());
        let claim = restricted_claim(&x).expect("serializes unknown country as absent");
        assert!(!claim.as_object().unwrap().contains_key("country_code"));
        x.country_code = Some("DK".into());
        assert!(validate(&x).is_ok());
        x.country_code = Some("dk".into());
        assert!(validate(&x).is_err());
        x.country_code = None;

        x.source_url = Some("https://example.org/source".into());
        assert!(validate(&x).is_ok());
        x.source_url = Some("javascript:alert(1)".into());
        assert!(validate(&x).is_err());
        x.source_url = None;
        assert!(validate(&x).is_ok());
    }
    #[test]
    fn facility_requires_activity_but_not_an_observation_date() {
        let mut x = sample("facility");
        x.label = Some("Synthetic facility".into());
        x.claimed_activity = None;
        assert_eq!(validate(&x), Err("facility requires a primary activity"));
        x.claimed_activity = Some("   ".into());
        assert!(validate(&x).is_err());
        x.claimed_activity = Some("unclassified".into());
        assert!(x.observed_on.is_none());
        assert!(validate(&x).is_ok());
    }
    #[test]
    fn replies_require_public_permission_a_parent_and_text_without_location_payloads() {
        let mut reply = sample("reply");
        assert!(validate(&reply).is_err());
        reply.parent_contribution_id = Some(Uuid::new_v4());
        reply.description = Some("Synthetic reply".into());
        assert!(validate(&reply).is_err());
        reply.publication_consent = true;
        reply.public_username = Some("Synthetic member".into());
        assert!(validate(&reply).is_ok());
        reply.claimed_latitude = Some(0.0);
        reply.claimed_longitude = Some(0.0);
        assert!(validate(&reply).is_err());
    }
    #[test]
    fn public_usernames_are_optional_bounded_and_not_an_account_identity() {
        assert!(valid_public_username("示".repeat(40).as_str()));
        assert!(!valid_public_username(" "));
        assert!(!valid_public_username("line\nbreak"));
        assert!(!valid_public_username("x".repeat(41).as_str()));
        let mut request = sample("privacy_removal");
        request.target_record_id = Some(Uuid::new_v4());
        request.description = Some("Synthetic private request".into());
        request.public_username = Some("Do not publish".into());
        assert!(validate(&request).is_err());
    }
    #[test]
    fn evidence_without_source_needs_target_and_nonblank_description() {
        let mut x = sample("evidence");
        x.target_record_id = Some(Uuid::nil());
        assert!(validate(&x).is_err());
        x.description = Some("   ".into());
        assert!(validate(&x).is_err());
        x.description = Some("Synthetic supporting context".into());
        assert!(validate(&x).is_ok());
        x.source_url = Some("https://example.org/evidence".into());
        x.description = None;
        assert!(validate(&x).is_ok());
        x.source_url = Some("file:///private".into());
        assert!(validate(&x).is_err());
    }
    #[test]
    fn credentials_contact_and_unknown_fields_are_separate_or_rejected() {
        let mut x = sample("facility");
        x.label = Some("Synthetic".into());
        x.country_code = Some("DK".into());
        x.source_url = Some("https://example.org".into());
        x.contact_email = Some("person@example.org".into());
        assert!(validate(&x).is_ok());
        assert!(serde_json::from_value::<SubmissionInput>(
            json!({"kind":"facility","consent":true,"operator_token":"secret"})
        )
        .is_err());
    }
    #[test]
    fn receipt_comparison_is_constant_work_over_longer_length() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"ab"));
    }
    #[test]
    fn public_profile_and_release_are_mandatory() {
        assert!(!valid_public_query(&PublicQuery {
            profile: None,
            release_id: Some("r1".into())
        }));
        assert!(!valid_public_query(&PublicQuery {
            profile: Some("official".into()),
            release_id: Some("r1".into())
        }));
        assert!(valid_public_query(&PublicQuery {
            profile: Some("community".into()),
            release_id: Some("r1".into())
        }));
    }
    #[test]
    fn injected_config_is_bounded_without_environment_mutation() {
        assert!(!CommunityConfig::disabled().enabled);
        assert!(CommunityConfig::local_pilot(
            false,
            30,
            7,
            14,
            20,
            100,
            "a sufficiently long operator token".into()
        )
        .is_ok());
        assert!(CommunityConfig::local_pilot(
            false,
            5,
            7,
            14,
            20,
            100,
            "a sufficiently long operator token".into()
        )
        .is_err());
        assert!(CommunityConfig::local_pilot(false, 30, 7, 14, 20, 100, "short".into()).is_err());
    }
    #[test]
    fn receipt_secret_cannot_authorize_operator_routes() {
        let config = CommunityConfig {
            enabled: true,
            public_enabled: false,
            subscriptions_enabled: false,
            retention_days: 30,
            contact_retention_days: 7,
            receipt_days: 14,
            daily_intake_cap: 5,
            pending_cap: 25,
            operator_tokens: vec!["operator-secret-which-is-not-a-receipt".into()],
            operators: Vec::new(),
            secure: secure::Config::disabled(),
            email: None,
        };
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::AUTHORIZATION,
            HeaderValue::from_static("Bearer contributor-receipt-secret"),
        );
        assert!(!operator_ok(&config, &headers));
        headers.insert(
            axum::http::header::AUTHORIZATION,
            HeaderValue::from_static("Bearer operator-secret-which-is-not-a-receipt"),
        );
        assert!(operator_ok(&config, &headers));
    }
    #[test]
    fn operator_token_settings_accept_multiple_and_preserve_legacy() {
        let first = "a".repeat(32);
        let second = "b".repeat(48);
        assert_eq!(operator_tokens_from_settings(Some(first.clone()), None).unwrap(), vec![first.clone()]);
        let plural = serde_json::to_string(&vec![second.clone(), first.clone()]).unwrap();
        assert_eq!(operator_tokens_from_settings(None, Some(plural.clone())).unwrap(), vec![first.clone(), second.clone()]);
        // Overlap during rotation does not create duplicate accepted entries.
        assert_eq!(operator_tokens_from_settings(Some(first.clone()), Some(plural)).unwrap(), vec![first.clone(), second.clone()]);
        let mut config = CommunityConfig::local_pilot(false, 30, 7, 14, 20, 100, first.clone()).unwrap();
        config.operator_tokens.push(second.clone());
        let mut headers = HeaderMap::new();
        assert!(!operator_ok(&config, &headers));
        for token in [&first, &second] {
            headers.insert(axum::http::header::AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {token}")).unwrap());
            assert!(operator_ok(&config, &headers));
        }
        config.operator_tokens.retain(|token| token != &second);
        assert!(!operator_ok(&config, &headers));
        for token in ["contributor-receipt-secret", "unknown-operator-token-which-is-not-configured"] {
            headers.insert(axum::http::header::AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {token}")).unwrap());
            assert!(!operator_ok(&config, &headers));
        }
        headers.insert(axum::http::header::AUTHORIZATION, HeaderValue::from_str(&first).unwrap());
        assert!(!operator_ok(&config, &headers));
        assert!(!operator_ok(&CommunityConfig::disabled(), &headers));
    }
    #[test]
    fn operator_token_settings_fail_closed_without_echoing_secrets() {
        assert!(operator_tokens_from_settings(None, None).is_err());
        for value in ["[]", "not json", "{}", "[123]", "[\"short\"]", "[null]"] {
            assert!(operator_tokens_from_settings(Some("legacy".repeat(8)), Some(value.into())).is_err());
        }
        for length in [31, 513] {
            let secret = "s".repeat(length);
            let error = operator_tokens_from_settings(None, Some(serde_json::to_string(&vec![secret.clone()]).unwrap())).unwrap_err();
            assert!(!error.contains(&secret));
        }
        let thirty_two: Vec<String> = (0..32).map(|index| format!("token-{index:02}-{}", "x".repeat(32))).collect();
        assert_eq!(operator_tokens_from_settings(None, Some(serde_json::to_string(&thirty_two).unwrap())).unwrap().len(), 32);
        assert!(operator_tokens_from_settings(Some("legacy".repeat(8)), Some(serde_json::to_string(&thirty_two).unwrap())).is_err());
        assert!(operator_tokens_from_settings(None, Some(serde_json::to_string(&vec!["x".repeat(32); 33]).unwrap())).is_err());
    }
    #[test]
    fn named_operator_identity_is_server_resolved_and_rotation_keeps_the_id() {
        let first="a".repeat(40); let second="b".repeat(40);
        let configured=json!([{"id":"moderator-1","label":"First moderator","token":first},{"id":"moderator-1","label":"First moderator","token":second}]).to_string();
        let (tokens,operators)=configured_operators(Some(first.clone()),None,Some(configured)).unwrap();
        assert_eq!(tokens.len(),2);
        let mut config=CommunityConfig::local_pilot(false,30,7,14,20,100,first.clone()).unwrap();
        config.operator_tokens=tokens;config.operators=operators;
        for token in [first,second] {
            let mut headers=HeaderMap::new();headers.insert(axum::http::header::AUTHORIZATION,HeaderValue::from_str(&format!("Bearer {token}")).unwrap());
            let actor=operator_identity(&config,&headers).unwrap();assert_eq!(actor.id.as_deref(),Some("moderator-1"));assert_eq!(actor.label,"First moderator");
            let public=json!(actor).to_string();assert!(!public.contains(&token));
        }
        assert!(operator_identity(&config,&HeaderMap::new()).is_none());
        for rows in [json!([]),json!([{"id":"bad id","label":"Moderator","token":"a".repeat(40)}]),json!([{"id":"one","label":"One","token":"a".repeat(40)},{"id":"two","label":"Two","token":"a".repeat(40)}])] {
            assert!(configured_operators(None,None,Some(rows.to_string())).is_err());
        }
    }
    #[test]
    fn request_body_is_bounded() {
        assert!(MAX_BODY >= 10 * 1024 && MAX_BODY <= 16 * 1024);
    }

    #[test]
    fn moderator_posting_requires_explicit_named_public_identity() {
        let token="a".repeat(40);
        let legacy="b".repeat(40);
        let named=json!([{"id":"human","label":"Private moderator alias","token":token,"public_name":"Project team"},
                         {"id":"maintenance","label":"Scheduled maintenance","token":"c".repeat(40)}]);
        let (tokens,operators)=configured_operators(Some(legacy.clone()),None,Some(named.to_string())).unwrap();
        let mut config=CommunityConfig::local_pilot(true,180,180,180,200,2000,legacy.clone()).unwrap();
        config.operator_tokens=tokens;config.operators=operators;
        for (credential,expected) in [(token,true),(legacy,false),("c".repeat(40),false)] {
            let mut headers=HeaderMap::new();
            headers.insert(axum::http::header::AUTHORIZATION,HeaderValue::from_str(&format!("Bearer {credential}")).unwrap());
            let actor=operator_identity(&config,&headers).unwrap();
            assert_eq!(actor.posting_enabled,expected);
            assert_eq!(actor.public_name.as_deref(),if expected {Some("Project team")} else {None});
            assert!(!json!(actor).to_string().contains(&credential));
        }
        for name in ["", " invalid ", "Bad\nName", &"x".repeat(41)] {
            let value=json!([{"id":"human","label":"Moderator","token":"a".repeat(40),"public_name":name}]);
            assert!(configured_operators(None,None,Some(value.to_string())).is_err());
        }
        let forged=json!({"kind":"general","title":"Hello","description":"Text","consent":true,"author_role":"moderator"});
        assert!(serde_json::from_value::<SubmissionInput>(forged).is_err());
    }

    #[tokio::test]
    async fn capabilities_exposes_only_enabled_and_supported_types() {
        let enabled = CommunityConfig::local_pilot(
            false,
            30,
            7,
            14,
            20,
            100,
            "a sufficiently long operator token".into(),
        )
        .unwrap();
        let response = capabilities(Extension(CommunityState { config: enabled })).await;
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(response.into_body(), MAX_BODY)
            .await
            .unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&bytes).unwrap(),
            json!({"enabled":true,"bug_reports_enabled":true,"replies_enabled":false,"reports_enabled":false,"types":["facility","general","evidence","correction","duplicate","privacy_removal"]})
        );

        let response = capabilities(Extension(CommunityState {
            config: CommunityConfig::disabled(),
        }))
        .await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}
