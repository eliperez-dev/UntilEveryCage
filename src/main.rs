// Until Every Cage is Empty
// Copyright (C) 2025 Eli Perez
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program. If not, see <https://www.gnu.org/licenses/>.

// Contact the developer directly at untileverycageproject@protonmail.com
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method};
use axum::http::{Request, Response, header};
use axum::{Extension, Json, http::StatusCode, response::IntoResponse};
use axum::{Router, routing::{any, get}};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tower_http::compression::{CompressionLayer, CompressionLevel};
use tower_http::cors::{AllowOrigin, CorsLayer};

use deadpool_postgres::{Config, Hook, HookError, ManagerConfig, RecyclingMethod, Runtime};
use tokio_postgres::NoTls;
use tower_http::services::{ServeDir, ServeFile};

mod private_environment;
mod database_tls;
mod landing;

// This belongs to the API process's pool only.  It is deliberately not a
// database-role setting: importers, migrations, and maintenance connections
// must be able to run their bounded batch work independently of HTTP request
// lifetime.  PostgreSQL cancels a statement even if a client disconnect is
// not observed promptly by the server/pool.
const API_STATEMENT_TIMEOUT: &str = "30s";

fn api_database_config(url: String, mode: &str) -> Config {
    let mut config = Config::new();
    config.url = Some(url);
    config.manager = Some(ManagerConfig {
        recycling_method: RecyclingMethod::Fast,
    });
    if mode == "production" {
        // Supplying a TLS connector alone still permits PostgreSQL's default
        // sslmode=prefer to fall back to plaintext. Override even an explicit
        // sslmode=disable in the URL for both production pools.
        config.ssl_mode = Some(deadpool_postgres::SslMode::Require);
    }
    config
}

fn api_pool_builder(
    builder: deadpool_postgres::PoolBuilder,
) -> deadpool_postgres::PoolBuilder {
    builder.post_create(Hook::async_fn(|client, _| {
        Box::pin(async move {
            let setting = format!("SET statement_timeout = '{API_STATEMENT_TIMEOUT}'");
            client
                .batch_execute(&setting)
                .await
                .map_err(HookError::Backend)
        })
    }))
}

async fn private_preview_no_store(
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    response
}

async fn public_not_found() -> StatusCode {
    StatusCode::NOT_FOUND
}

/// Reserve non-public namespaces before the SPA fallback. Static V2 routes
/// still win route matching; every other API or development path is a 404.
fn production_route_boundary<S>(router: Router<S>) -> Router<S>
where
    S: Clone + Send + Sync + 'static,
{
    router
        .route("/api", any(public_not_found))
        .route("/api/{*path}", any(public_not_found))
        .route("/dev", any(public_not_found))
        .route("/dev/{*path}", any(public_not_found))
}

pub fn app(state: uec_api::ApiState, proxy: private_environment::ProxyConfig) -> Router {
    let cors = cors_layer().expect("CORS configuration must be validated before app startup");
    let runtime_mode = std::env::var("UEC_RUNTIME_MODE").unwrap_or_else(|_| "development".into());
    let community = uec_api::community::CommunityConfig::from_env(&runtime_mode)
        .expect("community pilot configuration must be valid before app startup");
    let bind_host = std::env::var("UEC_BIND_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    validate_community_bind(community.enabled, &runtime_mode, &bind_host)
        .expect("community configuration must permit this bind");
    let metrics = Arc::new(OperationalMetrics::default());
    // Production is intentionally a smaller router, not the development
    // router guarded only by tokens. Community intake is the one separately
    // provisioned exception: it uses the restricted community pool, never the
    // public serving pool.
    let public_router = Router::new()
        .route("/health/live", get(liveness))
        .route("/health/ready", get(readiness))
        .route("/health/diagnostics", get(diagnostics))
        .route("/api/v2/locations", get(uec_api::get_v2_locations_handler))
        .route("/api/v2/map/matches", get(uec_api::get_v2_map_matches_handler))
        .route("/api/v2/releases", get(uec_api::get_v2_releases_handler))
        .route(
            "/api/v2/releases/manifest",
            get(uec_api::get_v2_release_manifest_handler),
        )
        .route(
            "/api/v2/map/municipality-references",
            get(uec_api::municipality_references::get),
        )
        .route(
            "/api/v2/map/feed",
            get(uec_api::get_v2_public_map_feed_handler),
        )
        .route(
            "/api/v2/releases/{release_id}/map/tiles/{*tile_path}",
            get(uec_api::get_v2_map_tile_handler),
        )
        .route(
            "/api/v2/locations.csv",
            get(uec_api::get_v2_locations_export_handler),
        )
        .route(
            "/api/v2/discovery/filters",
            get(uec_api::get_v2_filter_metadata_handler),
        )
        .route(
            "/api/v2/discovery/facets",
            get(uec_api::get_v2_facets_handler),
        )
        .route(
            "/api/v2/locations/{facility_id}",
            get(uec_api::get_v2_location_detail_handler),
        )
        .route(
            "/api/v2/locations/{facility_id}/aphis-report-links",
            get(uec_api::get_v2_aphis_report_links_handler),
        )
        .route(
            "/api/v2/graph/connections",
            get(uec_api::graph_public::connections),
        )
        .route(
            "/api/v2/graph/entities",
            get(uec_api::graph_public::entities),
        )
        .route(
            "/api/v2/graph/entities/{entity_id}/neighborhood",
            get(uec_api::graph_public::neighborhood),
        )
        .route(
            "/api/v2/graph/entities/{entity_id}/evidence",
            get(uec_api::graph_public::evidence_references),
        );
    let router = if runtime_mode == "production" {
        production_route_boundary(public_router.merge(uec_api::community::routes(community)))
    } else {
        public_router
        .merge(uec_api::community::routes(community))
        .route("/api/locations", get(uec_api::get_locations_handler))
        .nest(
            "/dev/real-preview",
            Router::new()
                .route("/locations", get(uec_api::get_real_preview_list_handler))
                .route("/viewport", get(uec_api::get_real_preview_viewport_handler))
                .route("/map/feed", get(uec_api::get_real_preview_map_feed_handler))
                .route("/map/tiles/{z}/{x}/{y}", get(uec_api::get_real_preview_map_tile_handler))
                .route("/map/references/{reference_key}", get(uec_api::get_real_preview_reference_handler))
                .route("/locations/{id}", get(uec_api::get_real_preview_detail_handler))
                .route("/facets", get(uec_api::get_real_preview_facets_handler))
                .route("/counts", get(uec_api::get_real_preview_counts_handler))
                .layer(axum::middleware::from_fn(private_preview_no_store)),
        )
        .route(
            "/api/dev/preview/candidates",
            get(uec_api::get_dev_candidate_preview_handler),
        )
        .route(
            "/api/private/graph/entities",
            get(uec_api::graph_private::entities),
        )
        .route(
            "/api/private/graph/connections",
            get(uec_api::graph_private::connections),
        )
        .route(
            "/api/private/graph/entities/{entity_id}/neighborhood",
            get(uec_api::graph_private::neighborhood),
        )
        .route(
            "/api/private/graph/queues/{kind}",
            get(uec_api::graph_private::queue),
        )
        .route(
            "/api/dev/preview/test-release/locations",
            get(uec_api::get_dev_test_release_locations_handler),
        )
        .route(
            "/api/dev/preview/test-release/locations/{facility_id}",
            get(uec_api::get_dev_test_release_location_detail_handler),
        )
        .route(
            "/api/dev/preview/test-release/map/feed",
            get(uec_api::get_dev_test_release_map_feed_handler),
        )
        .route(
            "/api/dev/preview/test-release/discovery/facets",
            get(uec_api::get_dev_test_release_facets_handler),
        )
        .route(
            "/api/dev/preview/test-release/locations.csv",
            get(uec_api::get_dev_test_release_export_handler),
        )
        .route(
            "/api/aphis-reports",
            get(uec_api::get_aphis_reports_handler),
        )
        .route(
            "/api/inspection-reports",
            get(uec_api::get_inspection_reports_handler),
        )
        .route("/api/aphis-query", get(uec_api::get_aphis_query_handler))
        .route(
            "/api/private/graph/search",
            get(uec_api::get_private_graph_search_handler),
        )
        .route(
            "/api/private/graph/traverse",
            get(uec_api::get_private_graph_traverse_handler),
        )
    };
    let landing = landing::route();
    router
        .route("/", landing.clone())
        .route("/index.html", landing)
        // A missing build asset or API reference file must stay a plain 404.
        .nest_service("/assets", ServeDir::new("static/assets"))
        .nest_service("/reference", ServeDir::new("static/reference"))
        // A public client-side route may use the Svelte history fallback, but
        // unregistered API/private paths still resolve before it and return 404.
        .fallback_service(
            ServeDir::new("static").not_found_service(ServeFile::new("static/index.html")),
        )
        // Keep cached map bytes unmodified. Tower negotiates a standard
        // transport encoding per request and adds Vary: Accept-Encoding.
        // Large cached map bodies must not monopolize the async runtime while
        // compressing and delay unrelated list requests.
        .layer(CompressionLayer::new().gzip(true).br(true).quality(CompressionLevel::Fastest))
        .layer(axum::middleware::from_fn_with_state(
            RateLimitState {
                limiter: Limiter::default(),
                proxy,
            },
            rate_limit,
        ))
        .layer(axum::middleware::from_fn(request_observability))
        .layer(cors)
        .layer(Extension(metrics))
        .layer(axum::middleware::from_fn(community_no_store))
        .layer(axum::middleware::from_fn(revalidate_html))
        .with_state(state)
}

// A return visit must revalidate the HTML entry point, which names the
// current deployment's hashed assets. Keep asset and API caching independent.
async fn revalidate_html(
    request: Request<axum::body::Body>,
    next: axum::middleware::Next,
) -> Response<axum::body::Body> {
    let path = request.uri().path();
    let is_document_path = !path.starts_with("/api/") && !path.starts_with("/dev/")
        && std::path::Path::new(path).extension().is_none_or(|extension| extension == "html");
    let mut response = next.run(request).await;
    if response.headers().get(axum::http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.split(';').next() == Some("text/html"))
        || (is_document_path && response.status() == StatusCode::NOT_MODIFIED)
    {
        let headers = response.headers_mut();
        if !headers.get(header::CACHE_CONTROL).is_some_and(|value| value == "no-store") {
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        }
    }
    response
}

// Cover outer middleware failures and preflights as well as handler responses.
async fn community_no_store(
    request: Request<axum::body::Body>,
    next: axum::middleware::Next,
) -> Response<axum::body::Body> {
    let is_community = request.uri().path().starts_with("/api/community/")
        || request.uri().path().starts_with("/api/private/community/");
    let mut response = next.run(request).await;
    if is_community {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        response.headers_mut().insert(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        );
    }
    response
}

/// Aggregate-only, process-local operational counters. No request paths,
/// query values, addresses, identifiers, or payloads are retained.
#[derive(Default)]
struct OperationalMetrics {
    requests_total: AtomicU64,
    responses_success: AtomicU64,
    responses_client_error: AtomicU64,
    responses_server_error: AtomicU64,
    health_requests: AtomicU64,
    rate_limited: AtomicU64,
    missing_client_identity: AtomicU64,
    latency_ms_total: AtomicU64,
    latency_ms_max: AtomicU64,
}

impl OperationalMetrics {
    fn observe_response(&self, route_class: &str, status: StatusCode, elapsed: Duration) {
        self.requests_total.fetch_add(1, Ordering::Relaxed);
        match status.as_u16() {
            200..=399 => self.responses_success.fetch_add(1, Ordering::Relaxed),
            400..=499 => self.responses_client_error.fetch_add(1, Ordering::Relaxed),
            _ => self.responses_server_error.fetch_add(1, Ordering::Relaxed),
        };
        if route_class == "health" {
            self.health_requests.fetch_add(1, Ordering::Relaxed);
        }
        let latency_ms = elapsed.as_millis().min(60_000) as u64;
        self.latency_ms_total
            .fetch_add(latency_ms, Ordering::Relaxed);
        let mut previous = self.latency_ms_max.load(Ordering::Relaxed);
        while latency_ms > previous {
            match self.latency_ms_max.compare_exchange_weak(
                previous,
                latency_ms,
                Ordering::Relaxed,
                Ordering::Relaxed,
            ) {
                Ok(_) => break,
                Err(current) => previous = current,
            }
        }
    }

    fn snapshot(&self) -> serde_json::Value {
        serde_json::json!({
            "requests_total": self.requests_total.load(Ordering::Relaxed),
            "responses": {
                "success": self.responses_success.load(Ordering::Relaxed),
                "client_error": self.responses_client_error.load(Ordering::Relaxed),
                "server_error": self.responses_server_error.load(Ordering::Relaxed)
            },
            "health_requests": self.health_requests.load(Ordering::Relaxed),
            "rate_limited": self.rate_limited.load(Ordering::Relaxed),
            "missing_client_identity": self.missing_client_identity.load(Ordering::Relaxed),
            "latency_ms": {
                "total": self.latency_ms_total.load(Ordering::Relaxed),
                "max": self.latency_ms_max.load(Ordering::Relaxed)
            },
            "retention": "process_lifetime_only"
        })
    }
}

fn parse_cors_origins(
    mode: &str,
    configured: Option<&str>,
    legacy: Option<&str>,
) -> Result<Vec<HeaderValue>, &'static str> {
    if configured.is_some() && legacy.is_some() && configured != legacy {
        return Err("UEC_CORS_ORIGINS and legacy UEC_CORS_ORIGIN conflict");
    }
    let value = configured.or(legacy).unwrap_or(if mode == "development" {
        "http://localhost:3000"
    } else {
        ""
    });
    if mode == "production" && value.trim().is_empty() {
        return Err("UEC_CORS_ORIGINS is required in production");
    }
    let mut origins = Vec::new();
    for raw in value.split(',').map(str::trim).filter(|v| !v.is_empty()) {
        if raw == "*" || raw.contains('*') {
            return Err("UEC_CORS_ORIGINS must not contain wildcards");
        }
        let uri = raw
            .parse::<axum::http::Uri>()
            .map_err(|_| "UEC_CORS_ORIGINS contains a malformed origin")?;
        if !matches!(uri.scheme_str(), Some("http") | Some("https"))
            || uri.host().is_none()
            || !uri.path().is_empty() && uri.path() != "/"
            || uri.query().is_some()
            || raw.contains('#')
        {
            return Err("UEC_CORS_ORIGINS must contain bare http(s) origins");
        }
        origins.push(
            raw.parse::<HeaderValue>()
                .map_err(|_| "UEC_CORS_ORIGINS contains an invalid header value")?,
        );
    }
    if origins.is_empty() {
        return Err("UEC_CORS_ORIGINS must contain at least one origin");
    }
    Ok(origins)
}

fn cors_layer() -> Result<CorsLayer, &'static str> {
    let mode = std::env::var("UEC_RUNTIME_MODE").unwrap_or_else(|_| "development".into());
    let origins = parse_cors_origins(
        mode.as_str(),
        std::env::var("UEC_CORS_ORIGINS").ok().as_deref(),
        std::env::var("UEC_CORS_ORIGIN").ok().as_deref(),
    )?;
    Ok(CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            axum::http::header::CONTENT_TYPE,
            axum::http::header::ACCEPT,
            axum::http::HeaderName::from_static("x-uec-dev-preview-token"),
        ]))
}

fn preview_config(
    mode: &str,
    opt_in: Option<&str>,
    bind_host: &str,
    token: Option<&str>,
    cors_origins: Option<&str>,
    legacy_cors_origin: Option<&str>,
) -> Result<Option<String>, &'static str> {
    let enabled = match opt_in.unwrap_or("false") {
        "true" => true,
        "false" | "" => false,
        _ => return Err("UEC_DEV_PREVIEW must be true or false"),
    };
    let host = bind_host
        .parse::<IpAddr>()
        .map_err(|_| "UEC_BIND_HOST must be a valid IP address")?;
    let token = token.filter(|value| !value.is_empty());
    if mode == "production" && (enabled || token.is_some()) {
        return Err("development candidate preview is unavailable in production");
    }
    if !enabled {
        if token.is_some() {
            return Err("UEC_DEV_PREVIEW_TOKEN requires UEC_DEV_PREVIEW=true");
        }
        return Ok(None);
    }
    if mode != "development" {
        return Err("candidate preview requires development runtime mode");
    }
    if !host.is_loopback() {
        return Err("candidate preview requires an exact loopback bind host");
    }
    let token = token.ok_or("UEC_DEV_PREVIEW_TOKEN is required when preview is enabled")?;
    let cors = cors_origins
        .or(legacy_cors_origin)
        .unwrap_or("http://localhost:3000");
    for origin in cors
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let uri = origin
            .parse::<axum::http::Uri>()
            .map_err(|_| "candidate preview CORS origin is invalid")?;
        let origin_host = uri
            .host()
            .ok_or("candidate preview CORS origin must have a host")?;
        let origin_ip = origin_host.parse::<IpAddr>().ok();
        if !matches!(origin_host, "localhost") && !origin_ip.is_some_and(|ip| ip.is_loopback()) {
            return Err("candidate preview CORS origins must be loopback only");
        }
    }
    Ok(Some(token.to_owned()))
}

const RATE_WINDOW: Duration = Duration::from_secs(60);
const RATE_LIMIT: u32 = 60;
#[derive(Clone, Default)]
struct Limiter(Arc<Mutex<HashMap<String, (Instant, u32)>>>);

#[derive(Clone)]
struct RateLimitState {
    limiter: Limiter,
    proxy: private_environment::ProxyConfig,
}

impl Limiter {
    fn allow(&self, key: String, now: Instant) -> bool {
        let mut entries = self.0.lock().expect("rate limiter mutex poisoned");
        entries.retain(|_, (started, _)| now.duration_since(*started) < RATE_WINDOW);
        let entry = entries.entry(key).or_insert((now, 0));
        if now.duration_since(entry.0) >= RATE_WINDOW {
            *entry = (now, 0);
        }
        entry.1 += 1;
        entry.1 <= RATE_LIMIT
    }
}

fn client_key(
    request: &Request<axum::body::Body>,
    proxy: &private_environment::ProxyConfig,
) -> Option<String> {
    let trusted_peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .is_some_and(|ConnectInfo(peer)| {
            private_environment::peer_is_trusted_proxy(peer.ip(), proxy)
        });
    if proxy.trust_forwarded_for && trusted_peer {
        // Proxies append to this list. Only the first untrusted hop walking
        // from the right is a client identity; a caller controls earlier hops.
        // Treat repeated header fields as one ordered list as well.
        for field in request.headers().get_all("x-forwarded-for").iter().rev() {
            for raw in field.to_str().ok()?.rsplit(',') {
                let ip = raw.trim().parse::<IpAddr>().ok()?.to_canonical();
                if !private_environment::peer_is_trusted_proxy(ip, proxy) {
                    return Some(format!("proxy:{ip}"));
                }
            }
        }
    }
    request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(peer)| format!("peer:{}", peer.ip().to_canonical()))
}

async fn rate_limit(
    State(config): State<RateLimitState>,
    request: Request<axum::body::Body>,
    next: axum::middleware::Next,
) -> Response<axum::body::Body> {
    // Local real-preview pages are small (at most 500 candidates) and the
    // loopback-only route applies its own token check. A normal world-map
    // viewport may require more than 60 cursor pages, so counting these
    // private requests against the public per-client quota makes the map
    // fail partway through loading. Keep health probes and public limits as-is.
    if request.uri().path().starts_with("/health/")
        || request.uri().path().starts_with("/dev/real-preview/")
    {
        return next.run(request).await;
    }
    let Some(key) = client_key(&request, &config.proxy) else {
        if let Some(metrics) = request.extensions().get::<Arc<OperationalMetrics>>() {
            metrics
                .missing_client_identity
                .fetch_add(1, Ordering::Relaxed);
        }
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    if !config.limiter.allow(key, Instant::now()) {
        if let Some(metrics) = request.extensions().get::<Arc<OperationalMetrics>>() {
            metrics.rate_limited.fetch_add(1, Ordering::Relaxed);
        }
        return Response::builder()
            .status(StatusCode::TOO_MANY_REQUESTS)
            .header(header::RETRY_AFTER, RATE_WINDOW.as_secs().to_string())
            .header(header::CONTENT_TYPE, "application/json")
            .body(axum::body::Body::from(
                r#"{"api_version":"v2","error":{"code":"rate_limited","message":"request rate limit exceeded"}}"#,
            ))
            .unwrap();
    }
    next.run(request).await
}

fn request_route_class(path: &str) -> &'static str {
    match path {
        "/health/live" | "/health/ready" | "/health/diagnostics" => "health",
        "/api/v2/locations" => "v2_locations_list",
        "/api/v2/locations.csv" => "v2_locations_export",
        "/api/v2/map/feed" => "v2_map_feed",
        "/api/v2/map/municipality-references" => "v2_municipality_references",
        "/api/v2/map/matches" => "v2_map_matches",
        "/api/v2/discovery/filters" => "v2_discovery_filters",
        "/api/v2/discovery/facets" => "v2_discovery_facets",
        "/api/v2/releases" => "v2_release_catalog",
        "/api/v2/releases/manifest" => "v2_release_manifest",
        path if path.starts_with("/api/v2/releases/") && path.contains("/map/tiles/") => "v2_map_tile",
        path if path.starts_with("/api/v2/locations/") => "v2_location_detail",
        path if path.starts_with("/api/v2/") => "v2_other",
        path if path.starts_with("/api/") => "api_other",
        _ => "other",
    }
}

fn request_log_payload(
    method: &Method,
    path: &str,
    status: StatusCode,
    elapsed: Duration,
) -> serde_json::Value {
    let elapsed_ms = elapsed.as_millis().min(60_000) as u64;
    let outcome = match status.as_u16() {
        200..=399 => "success",
        400..=499 => "client_error",
        _ => "server_error",
    };
    serde_json::json!({
        "event": "http_request",
        "method": method.as_str(),
        "route_class": request_route_class(path),
        "status": status.as_u16(),
        "outcome": outcome,
        "latency_ms": elapsed_ms,
    })
}

async fn request_observability(
    request: Request<axum::body::Body>,
    next: axum::middleware::Next,
) -> Response<axum::body::Body> {
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let route_class = request_route_class(&path);
    let metrics = request
        .extensions()
        .get::<Arc<OperationalMetrics>>()
        .cloned();
    let started = Instant::now();
    let response = next.run(request).await;
    if let Some(metrics) = metrics {
        metrics.observe_response(route_class, response.status(), started.elapsed());
    }
    println!(
        "{}",
        request_log_payload(&method, &path, response.status(), started.elapsed())
    );
    response
}

async fn liveness() -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "service": "uec-api",
        "application_version": env!("CARGO_PKG_VERSION")
    }))
}

async fn diagnostics(
    State(state): State<uec_api::ApiState>,
    Extension(metrics): Extension<Arc<OperationalMetrics>>,
) -> impl IntoResponse {
    let mode = std::env::var("UEC_RUNTIME_MODE").unwrap_or_else(|_| "development".into());
    let database_configured = state.database.is_some();
    let proxy_trust = match std::env::var("UEC_TRUST_PROXY").as_deref() {
        Ok("true") => "enabled_with_configured_boundary",
        Ok("false") | Err(_) => "disabled",
        Ok(_) => "invalid_configuration",
    };
    Json(serde_json::json!({
        "status": "ok",
        "service": "uec-api",
        "runtime_mode": mode,
        "database_configured": database_configured,
        "service_state": if database_configured { "configured" } else { "degraded_database_unconfigured" },
        "proxy_trust": proxy_trust,
        "startup_gates": {
            "restriction_ledger": if mode == "production" { "verified" } else { "not_required_development" },
            "release_manifest": if mode == "production" { "verified" } else { "not_required_development" }
        },
        "privacy": {
            "request_payloads": "not_reported",
            "visitor_location": "not_reported",
            "diagnostic_identifiers": "excluded"
        },
        "operational_metrics": metrics.snapshot()
    }))
}

async fn readiness(
    axum::extract::State(state): axum::extract::State<uec_api::ApiState>,
) -> impl IntoResponse {
    let Some(pool) = state.database else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({"status": "not_ready", "reason": "database_not_configured"})),
        )
            .into_response();
    };
    match pool.get().await {
        Ok(client) => match client.query_one(r#"
            WITH required_relations(name) AS (
                VALUES ('uec.releases'), ('uec.release_manifests'),
                       ('uec.map_facilities_display_history'),
                       ('uec.publication_review_release_current'),
                       ('uec.public_access_restricted')
            ), required_columns(schema_name, table_name, column_name) AS (
                VALUES ('uec','releases','release_id'), ('uec','releases','status'),
                       ('uec','releases','test_only'), ('uec','releases','profile'),
                       ('uec','releases','ruleset_version'), ('uec','releases','created_at'),
                       ('uec','release_manifests','release_id'), ('uec','release_manifests','manifest'),
                       ('uec','release_manifests','manifest_sha256'),
                       ('uec','map_facilities_display_history','facility_id'),
                       ('uec','map_facilities_display_history','release_id'),
                       ('uec','map_facilities_display_history','release_ruleset_version'),
                       ('uec','map_facilities_display_history','provenance_origin_type'),
                       ('uec','publication_review_release_current','source_record_id'),
                       ('uec','publication_review_release_current','release_id'),
                       ('uec','publication_review_release_current','factual_review_status'),
                       ('uec','publication_review_release_current','privacy_screening_status'),
                       ('uec','publication_review_release_current','maintainer_approval'),
                       ('uec','publication_review_release_current','publication_eligible'),
                       ('uec','public_access_restricted','source_record_id')
            )
            SELECT NOT EXISTS (
                SELECT 1 FROM required_relations
                WHERE to_regclass(name) IS NULL
            ) AND NOT EXISTS (
                SELECT 1 FROM required_columns required
                WHERE NOT EXISTS (
                    SELECT 1 FROM information_schema.columns found
                    WHERE found.table_schema = required.schema_name
                      AND found.table_name = required.table_name
                      AND found.column_name = required.column_name
                )
            )
        "#, &[]).await {
            Ok(row) if row.get::<_, bool>(0) => {
                Json(serde_json::json!({"status": "ready", "database": "ok", "schema": "migrated"})).into_response()
            }
            Ok(_) => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(serde_json::json!({"status": "not_ready", "reason": "database_schema_not_migrated"})),
            )
                .into_response(),
            Err(_) => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(serde_json::json!({"status": "not_ready", "reason": "database_query_failed"})),
            )
                .into_response(),
        },
        Err(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({"status": "not_ready", "reason": "database_pool_unavailable"})),
        )
            .into_response(),
    }
}

fn validate_runtime(
    mode: &str,
    database_url: Option<&str>,
    port: &str,
) -> Result<u16, &'static str> {
    if mode == "production"
        && database_url
            .map(|url| url.trim().is_empty())
            .unwrap_or(true)
    {
        return Err("UEC_DATABASE_URL is required in production");
    }
    if mode == "production"
        && database_url.is_some_and(|url| {
            let trimmed = url.trim();
            trimmed != url
                || trimmed.chars().any(char::is_whitespace)
                || !(trimmed.starts_with("postgres://") || trimmed.starts_with("postgresql://"))
        })
    {
        return Err("UEC_DATABASE_URL must be a PostgreSQL URL without whitespace");
    }
    if !matches!(mode, "development" | "production") {
        return Err("UEC_RUNTIME_MODE must be development or production");
    }
    match port.parse::<u16>() {
        Ok(port) if port > 0 => Ok(port),
        _ => Err("PORT must be a valid non-zero TCP port"),
    }
}

fn validate_bind_host(bind_host: &str) -> Result<IpAddr, &'static str> {
    bind_host
        .parse::<IpAddr>()
        .map_err(|_| "UEC_BIND_HOST must be a valid IP address")
}

fn validate_community_bind(enabled: bool, mode: &str, bind_host: &str) -> Result<(), &'static str> {
    if enabled
        && mode == "development"
        && !bind_host.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
    {
        return Err("development community intake requires a loopback bind");
    }
    Ok(())
}

fn community_pool_users_are_distinct(serving_user: &str, community_user: &str) -> bool {
    !serving_user.is_empty() && !community_user.is_empty() && serving_user != community_user
}

fn effective_community_database_url(
    configured: Option<String>,
    serving: Option<String>,
    enabled: bool,
    mode: &str,
) -> Option<String> {
    configured.or_else(|| (enabled && mode == "development").then_some(serving).flatten())
}

async fn validate_community_pool_identity(
    serving: &deadpool_postgres::Pool,
    community: &deadpool_postgres::Pool,
) -> Result<(), &'static str> {
    let serving = serving
        .get()
        .await
        .map_err(|_| "serving database pool unavailable")?;
    let community = community
        .get()
        .await
        .map_err(|_| "community database pool unavailable")?;
    let serving_user: String = serving
        .query_one("SELECT current_user", &[])
        .await
        .map_err(|_| "serving database identity query failed")?
        .get(0);
    let community_user: String = community
        .query_one("SELECT current_user", &[])
        .await
        .map_err(|_| "community database identity query failed")?
        .get(0);
    if community_pool_users_are_distinct(&serving_user, &community_user) {
        Ok(())
    } else {
        Err("UEC_COMMUNITY_DATABASE_URL must authenticate as a distinct restricted database role")
    }
}

#[cfg(unix)]
async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            let _ = signal.recv().await;
        }
    };
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    println!(
        "{}",
        serde_json::json!({"event":"server_stopping","reason":"shutdown_signal"})
    );
}

#[cfg(not(unix))]
async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    println!(
        "{}",
        serde_json::json!({"event":"server_stopping","reason":"shutdown_signal"})
    );
}

#[tokio::main]
async fn main() {
    let mode = std::env::var("UEC_RUNTIME_MODE").unwrap_or_else(|_| "development".to_string());
    let database_url = std::env::var("UEC_DATABASE_URL").ok();
    let configured_community_database_url = std::env::var("UEC_COMMUNITY_DATABASE_URL").ok();
    let port = std::env::var("PORT").unwrap_or_else(|_| "8000".to_string());
    let bind_host = std::env::var("UEC_BIND_HOST").unwrap_or_else(|_| {
        if mode == "development" {
            "127.0.0.1".into()
        } else {
            "0.0.0.0".into()
        }
    });
    if let Err(error) = validate_bind_host(&bind_host) {
        eprintln!(
            "{}",
            serde_json::json!({"event":"configuration_error","reason":error})
        );
        std::process::exit(2);
    }
    let port = validate_runtime(&mode, database_url.as_deref(), &port).unwrap_or_else(|error| {
        eprintln!(
            "{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}",
            error
        );
        std::process::exit(2)
    });
    let community = uec_api::community::CommunityConfig::from_env(&mode).unwrap_or_else(|error| {
        eprintln!("{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}", error);
        std::process::exit(2)
    });
    if community.enabled
        && mode == "production"
        && configured_community_database_url.as_deref().is_none_or(|url| {
            let trimmed = url.trim();
            trimmed != url
                || trimmed.chars().any(char::is_whitespace)
                || !(trimmed.starts_with("postgres://") || trimmed.starts_with("postgresql://"))
        })
    {
        eprintln!(
            "{}",
            "{\"event\":\"configuration_error\",\"reason\":\"UEC_COMMUNITY_DATABASE_URL is required for enabled community intake and must be a PostgreSQL URL without whitespace\"}"
        );
        std::process::exit(2);
    }
    if configured_community_database_url.as_deref().is_some_and(|url| {
        let trimmed = url.trim();
        trimmed != url
            || trimmed.chars().any(char::is_whitespace)
            || !(trimmed.starts_with("postgres://") || trimmed.starts_with("postgresql://"))
    }) {
        eprintln!(
            "{}",
            "{\"event\":\"configuration_error\",\"reason\":\"UEC_COMMUNITY_DATABASE_URL must be a PostgreSQL URL without whitespace\"}"
        );
        std::process::exit(2);
    }
    let community_database_url = effective_community_database_url(
        configured_community_database_url,
        database_url.clone(),
        community.enabled,
        &mode,
    );
    if let Err(error) = parse_cors_origins(
        mode.as_str(),
        std::env::var("UEC_CORS_ORIGINS").ok().as_deref(),
        std::env::var("UEC_CORS_ORIGIN").ok().as_deref(),
    ) {
        eprintln!(
            "{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}",
            error
        );
        std::process::exit(2);
    }
    let proxy = private_environment::parse_proxy_config(
        mode.as_str(),
        std::env::var("UEC_TRUST_PROXY").ok().as_deref(),
        std::env::var("UEC_TRUSTED_PROXY_CIDRS").ok().as_deref(),
    )
    .unwrap_or_else(|error| {
        eprintln!(
            "{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}",
            error
        );
        std::process::exit(2)
    });
    let startup_gate = private_environment::validate_startup(
        mode.as_str(),
        std::env::var("UEC_RESTRICTION_LEDGER_PATH").ok().as_deref(),
        std::env::var("UEC_RESTORED_RESTRICTION_SNAPSHOT_PATH")
            .ok()
            .as_deref(),
        std::env::var("UEC_RELEASE_MANIFEST_PATH").ok().as_deref(),
        std::env::var("UEC_RELEASE_MANIFEST_SHA256").ok().as_deref(),
    )
    .unwrap_or_else(|error| {
        eprintln!(
            "{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}",
            error
        );
        std::process::exit(2)
    });
    let dev_preview_token = preview_config(
        mode.as_str(),
        std::env::var("UEC_DEV_PREVIEW").ok().as_deref(),
        &bind_host,
        std::env::var("UEC_DEV_PREVIEW_TOKEN").ok().as_deref(),
        std::env::var("UEC_CORS_ORIGINS").ok().as_deref(),
        std::env::var("UEC_CORS_ORIGIN").ok().as_deref(),
    )
    .unwrap_or_else(|error| {
        eprintln!(
            "{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}",
            error
        );
        std::process::exit(2)
    });
    let build_pool = |url: String, certificate_pin: Option<String>| {
        let config = api_database_config(url, &mode);
        let pool = if mode == "production" {
            let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
            database_tls::connector(certificate_pin.as_deref())
                .map_err(str::to_owned)
                .and_then(|tls| config.builder(tls).map_err(|error| error.to_string()))
                .map(|builder| api_pool_builder(builder).runtime(Runtime::Tokio1))
                .and_then(|builder| builder.build().map_err(|error| error.to_string()))
        } else {
            config
                .builder(NoTls)
                .map_err(|error| error.to_string())
                .map(|builder| api_pool_builder(builder).runtime(Runtime::Tokio1))
                .and_then(|builder| builder.build().map_err(|error| error.to_string()))
        };
        match pool {
            Ok(pool) => Some(pool),
            Err(_) => {
                eprintln!(
                    "{}",
                    "{\"event\":\"database_pool_error\",\"reason\":\"pool_creation_failed\"}"
                );
                None
            }
        }
    };
    let database = database_url.and_then(|url| build_pool(url, std::env::var("UEC_DATABASE_TLS_CERT_SHA256").ok()));
    if mode == "production" && database.is_none() {
        std::process::exit(2);
    }
    let community_database = community_database_url.and_then(|url| build_pool(url, std::env::var("UEC_COMMUNITY_DATABASE_TLS_CERT_SHA256").ok()));
    if community.enabled && community_database.is_none() {
        eprintln!(
            "{}",
            "{\"event\":\"database_pool_error\",\"reason\":\"community_pool_creation_failed\"}"
        );
        std::process::exit(2);
    }
    if community.enabled && mode == "production" {
        let Some(serving) = database.as_ref() else {
            std::process::exit(2);
        };
        let Some(community_pool) = community_database.as_ref() else {
            std::process::exit(2);
        };
        if let Err(error) = validate_community_pool_identity(serving, community_pool).await {
            eprintln!("{{\"event\":\"configuration_error\",\"reason\":\"{}\"}}", error);
            std::process::exit(2);
        }
    }
    if let Err(reason) = community.validate_email_schema(community_database.as_ref()).await {
        eprintln!("{}", serde_json::json!({"event":"configuration_error","reason":reason}));
        std::process::exit(2);
    }
    let addr = format!("{}:{}", bind_host, port);
    println!(
        "{{\"event\":\"server_starting\",\"service\":\"uec-api\",\"mode\":\"{}\",\"port\":{},\"restriction_ledger\":\"{}\",\"release_manifest\":\"{}\"}}",
        mode, port, startup_gate.restriction_ledger, startup_gate.release_manifest
    );
    let (dev_test_release_id, dev_test_release_token) = match (
        std::env::var("UEC_TEST_RELEASE_ID").ok(),
        std::env::var("UEC_TEST_RELEASE_TOKEN").ok(),
    ) {
        (None, None) => (None, None),
        (Some(id), Some(token))
            if mode == "development"
                && bind_host
                    .parse::<IpAddr>()
                    .map(|ip| ip.is_loopback())
                    .unwrap_or(false)
                && !id.is_empty()
                && !token.is_empty() =>
        {
            (Some(id), Some(token))
        }
        _ => {
            eprintln!(
                "{{\"event\":\"configuration_error\",\"reason\":\"test release requires development loopback mode and both UEC_TEST_RELEASE_ID/UEC_TEST_RELEASE_TOKEN\"}}"
            );
            std::process::exit(2);
        }
    };

    let state = uec_api::ApiState {
        database,
        community_database,
        dev_preview_token,
        dev_test_release_id,
        dev_test_release_token,
    };
    if mode == "production" {
        let started = Instant::now();
        let response = uec_api::get_v2_facets_handler(
            State(state.clone()),
            Query(uec_api::V2LocationParams {
                profile: Some("official".into()),
                ..Default::default()
            }),
        ).await.into_response();
        let success = response.status().is_success();
        println!("{}", serde_json::json!({
            "event": "startup_facets_warmup", "success": success,
            "status": response.status().as_u16(), "elapsed_ms": started.elapsed().as_millis()
        }));
        if !success {
            std::process::exit(2);
        }
    }
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => listener,
        Err(_) => {
            eprintln!(
                "{}",
                serde_json::json!({"event":"server_bind_error","reason":"listener_bind_failed"})
            );
            std::process::exit(1);
        }
    };
    community.start_email_worker(&state);
    let warm_state = state.clone();
    let warm_development_facets = mode == "development";
    tokio::spawn(async move {
        let Some(pool) = warm_state.database.clone() else {
            return;
        };
        let Ok(client) = pool.get().await else {
            return;
        };
        let Ok(Some(release)) = client.query_opt(
            "SELECT r.release_id FROM uec.releases r JOIN uec.public_discovery_read_models model ON model.release_id=r.release_id JOIN uec.release_manifests manifest ON manifest.release_id=r.release_id AND manifest.manifest_sha256=model.manifest_sha256 WHERE r.status='promoted' AND r.test_only IS NOT TRUE AND r.profile='official' ORDER BY r.created_at DESC, r.release_id DESC LIMIT 1",
            &[],
        ).await else {
            return;
        };
        let release_id: String = release.get(0);
        drop(client);
        let _ = uec_api::get_v2_public_map_feed_handler(
            State(warm_state.clone()),
            HeaderMap::new(),
            Query(uec_api::PublicMapFeedParams {
                profile: Some("official".into()),
                release_id: Some(release_id.clone()),
                format: Some("compact".into()),
            }),
        )
        .await;
        if warm_development_facets {
            let _ = uec_api::get_v2_facets_handler(
                State(warm_state),
                Query(uec_api::V2LocationParams {
                    profile: Some("official".into()),
                    release_id: Some(release_id),
                    ..Default::default()
                }),
            ).await;
        }
    });
    let result = axum::serve(
        listener,
        app(state, proxy).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await;
    if result.is_err() {
        eprintln!(
            "{}",
            serde_json::json!({"event":"server_error","reason":"serve_failed"})
        );
        std::process::exit(1);
    }
    println!(
        "{}",
        serde_json::json!({"event":"server_stopped","reason":"graceful_shutdown"})
    );
}

#[cfg(test)]
mod config_tests {
    use axum::body::Body;
    use axum::http::{Method, StatusCode};
    use std::time::Duration;
    use tower::ServiceExt;

    use super::{
        parse_cors_origins, preview_config, request_log_payload, request_route_class,
        production_route_boundary, validate_bind_host, validate_runtime,
        API_STATEMENT_TIMEOUT, CompressionLayer, CompressionLevel,
    };

    #[test]
    fn api_database_statements_have_a_bounded_timeout() {
        assert_eq!(API_STATEMENT_TIMEOUT, "30s");
    }

    #[test]
    fn production_database_connections_cannot_disable_or_downgrade_tls() {
        use tokio_postgres::config::SslMode;
        for suffix in ["", "?sslmode=disable", "?sslmode=prefer", "?sslmode=require"] {
            let config = super::api_database_config(format!("postgresql://example.invalid/uec{suffix}"), "production");
            assert_eq!(config.get_pg_config().unwrap().get_ssl_mode(), SslMode::Require);
        }
        let config = super::api_database_config("postgresql://localhost/uec?sslmode=disable".into(), "development");
        assert_eq!(config.get_pg_config().unwrap().get_ssl_mode(), SslMode::Disable);
    }

    #[tokio::test]
    async fn html_entry_point_revalidates_without_changing_asset_cache() {
        let router = axum::Router::new()
            .route("/", axum::routing::get(|| async { axum::response::Html("<html></html>") }))
            .route("/featured", axum::routing::get(|| async {
                ([(axum::http::header::CACHE_CONTROL, "no-store")], axum::response::Html("<html></html>"))
            }))
            .route("/records/sample", axum::routing::get(|| async { StatusCode::NOT_MODIFIED }))
            .route("/assets/app.js", axum::routing::get(|| async { StatusCode::NOT_MODIFIED }))
            .layer(axum::middleware::from_fn(super::revalidate_html));
        for (path, expected) in [("/", Some("no-cache")), ("/featured", Some("no-store")), ("/records/sample", Some("no-cache")), ("/assets/app.js", None)] {
            let response = router.clone().oneshot(
                axum::http::Request::builder().uri(path).body(Body::empty()).unwrap()
            ).await.unwrap();
            assert_eq!(
                response.headers().get(axum::http::header::CACHE_CONTROL).and_then(|value| value.to_str().ok()),
                expected,
                "{path}",
            );
        }
    }

    #[tokio::test]
    async fn api_compression_negotiates_gzip_and_varies_by_encoding() {
        let router = axum::Router::new()
            .route(
                "/map",
                axum::routing::get(|| async {
                    (
                        [(axum::http::header::CONTENT_TYPE, "application/json")],
                        "x".repeat(1024),
                    )
                }),
            )
            .layer(CompressionLayer::new().gzip(true).br(true).quality(CompressionLevel::Fastest));
        let response = router
            .oneshot(
                axum::http::Request::builder()
                    .uri("/map")
                    .header(axum::http::header::ACCEPT_ENCODING, "gzip, br")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()[axum::http::header::CONTENT_ENCODING], "br");
        assert!(response.headers()[axum::http::header::VARY]
            .to_str()
            .unwrap()
            .contains("accept-encoding"));
    }

    #[tokio::test]
    async fn production_boundary_keeps_public_v2_and_rejects_private_legacy_and_preview_paths() {
        let router = production_route_boundary(
            axum::Router::new().route("/api/v2/locations", axum::routing::get(|| async { StatusCode::OK })),
        )
        .fallback(axum::routing::get(|| async { StatusCode::OK }));
        for path in ["/api/private/graph/entities", "/api/locations", "/api/dev/preview/candidates", "/dev/real-preview/locations"] {
            let response = router.clone().oneshot(
                axum::http::Request::builder().uri(path).body(Body::empty()).unwrap(),
            ).await.unwrap();
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
        }
        let response = router.oneshot(
            axum::http::Request::builder().uri("/api/v2/locations").body(Body::empty()).unwrap(),
        ).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[test]
    fn development_allows_local_defaults() {
        assert_eq!(validate_runtime("development", None, "8000"), Ok(8000));
    }
    #[test]
    fn production_requires_database() {
        assert_eq!(
            validate_runtime("production", None, "8000"),
            Err("UEC_DATABASE_URL is required in production")
        );
        assert_eq!(
            validate_runtime("production", Some("  "), "8000"),
            Err("UEC_DATABASE_URL is required in production")
        );
    }
    #[test]
    fn invalid_mode_and_port_are_rejected() {
        assert!(validate_runtime("test", Some("redacted"), "8000").is_err());
        assert!(validate_runtime("production", Some("redacted"), "bad").is_err());
        assert!(validate_runtime("production", Some("redacted"), "0").is_err());
        assert!(validate_bind_host("not-an-ip").is_err());
        assert!(validate_bind_host("127.0.0.1").is_ok());
    }
    #[test]
    fn production_rejects_non_postgres_or_whitespace_database_urls() {
        assert!(validate_runtime("production", Some("sqlite://private"), "8000").is_err());
        assert!(validate_runtime("production", Some("postgresql://db host"), "8000").is_err());
        assert!(validate_runtime("production", Some("postgresql://db/uec"), "8000").is_ok());
    }
    #[test]
    fn cors_requires_narrow_production_allowlist() {
        assert!(parse_cors_origins("production", None, None).is_err());
        assert!(parse_cors_origins("production", Some("*"), None).is_err());
        assert!(parse_cors_origins("production", Some("https://example.test/path"), None).is_err());
        assert!(
            parse_cors_origins(
                "production",
                Some("https://example.test"),
                Some("https://other.test")
            )
            .is_err()
        );
        assert_eq!(
            parse_cors_origins(
                "production",
                Some("https://example.test,https://research.test"),
                None
            )
            .unwrap()
            .len(),
            2
        );
        assert_eq!(
            parse_cors_origins("development", None, None).unwrap().len(),
            1
        );
    }

    #[test]
    fn candidate_preview_requires_loopback_opt_in_and_token() {
        assert!(
            preview_config("development", Some("true"), "127.0.0.1", None, None, None).is_err()
        );
        assert!(
            preview_config(
                "development",
                Some("true"),
                "0.0.0.0",
                Some("secret"),
                None,
                None
            )
            .is_err()
        );
        assert!(
            preview_config(
                "production",
                Some("true"),
                "127.0.0.1",
                Some("secret"),
                None,
                None
            )
            .is_err()
        );
        assert!(
            preview_config(
                "development",
                Some("true"),
                "127.0.0.1",
                Some("secret"),
                Some("https://remote.example"),
                None
            )
            .is_err()
        );
        assert_eq!(
            preview_config(
                "development",
                Some("true"),
                "127.0.0.1",
                Some("secret"),
                None,
                None
            )
            .unwrap()
            .as_deref(),
            Some("secret")
        );
        assert_eq!(
            preview_config("development", None, "127.0.0.1", None, None, None).unwrap(),
            None
        );
    }

    #[test]
    fn request_observability_uses_safe_bounded_route_fields() {
        let payload = request_log_payload(
            &Method::GET,
            "/api/v2/locations/synthetic-facility-id?latitude=51.5&longitude=-0.1",
            StatusCode::TOO_MANY_REQUESTS,
            Duration::from_secs(90_000),
        );
        assert_eq!(
            request_route_class("/api/v2/locations/synthetic-id"),
            "v2_location_detail"
        );
        assert_eq!(
            request_route_class("/api/v2/releases/private-release/map/tiles/4/8/6.mvt"),
            "v2_map_tile"
        );
        assert_eq!(request_route_class("/api/v2/map/feed"), "v2_map_feed");
        assert_eq!(request_route_class("/api/v2/map/matches"), "v2_map_matches");
        assert_eq!(payload["route_class"], "v2_location_detail");
        assert_eq!(payload["status"], 429);
        assert_eq!(payload["outcome"], "client_error");
        assert_eq!(payload["latency_ms"], 60_000);
        let serialized = payload.to_string();
        assert!(!serialized.contains("synthetic-facility-id"));
        assert!(!serialized.contains("latitude"));
        assert!(!serialized.contains("longitude"));
        assert!(!serialized.contains("query"));
    }

    #[test]
    fn operational_metrics_are_aggregate_and_bounded() {
        let metrics = super::OperationalMetrics::default();
        metrics.observe_response("health", StatusCode::OK, Duration::from_secs(90_000));
        metrics.observe_response(
            "v2_location_detail",
            StatusCode::NOT_FOUND,
            Duration::from_millis(7),
        );
        metrics.observe_response(
            "v2_locations_list",
            StatusCode::INTERNAL_SERVER_ERROR,
            Duration::from_millis(3),
        );
        let snapshot = metrics.snapshot();
        assert_eq!(snapshot["requests_total"], 3);
        assert_eq!(snapshot["responses"]["success"], 1);
        assert_eq!(snapshot["responses"]["client_error"], 1);
        assert_eq!(snapshot["responses"]["server_error"], 1);
        assert_eq!(snapshot["health_requests"], 1);
        assert_eq!(snapshot["latency_ms"]["max"], 60_000);
        assert_eq!(snapshot["retention"], "process_lifetime_only");
        let serialized = snapshot.to_string();
        assert!(!serialized.contains("location_detail"));
    }

    #[tokio::test]
    async fn missing_build_assets_do_not_return_the_spa_document() {
        let router = super::app(
            uec_api::ApiState {
                database: None,
                community_database: None,
                dev_preview_token: None,
                dev_test_release_id: None,
                dev_test_release_token: None,
            },
            super::private_environment::ProxyConfig {
                trust_forwarded_for: false,
                trusted_proxy_cidrs: Vec::new(),
            },
        );
        for path in ["/assets/retired-data-chunk.js", "/reference/missing-spec.json"] {
            let mut request = axum::http::Request::builder().uri(path).body(Body::empty()).unwrap();
            let peer = "127.0.0.1:40000".parse::<std::net::SocketAddr>().unwrap();
            request.extensions_mut().insert(axum::extract::ConnectInfo(peer));
            let response = router.clone().oneshot(request).await.unwrap();
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
            assert!(axum::body::to_bytes(response.into_body(), 1024).await.unwrap().is_empty(), "{path}");
        }
    }

    #[tokio::test]
    async fn diagnostics_exposes_safe_degraded_state_and_metrics() {
        use tower::ServiceExt;

        let router = super::app(
            uec_api::ApiState {
                database: None,
                community_database: None,
                dev_preview_token: None,
                dev_test_release_id: None,
                dev_test_release_token: None,
            },
            super::private_environment::ProxyConfig {
                trust_forwarded_for: false,
                trusted_proxy_cidrs: Vec::new(),
            },
        );
        let live_response = router
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .uri("/health/live")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(live_response.status(), StatusCode::OK);
        let live_body = axum::body::to_bytes(live_response.into_body(), usize::MAX)
            .await
            .unwrap();
        let live_value: serde_json::Value = serde_json::from_slice(&live_body).unwrap();
        assert_eq!(live_value["status"], "ok");
        assert_eq!(live_value["service"], "uec-api");
        assert_eq!(live_value["application_version"], env!("CARGO_PKG_VERSION"));
        let response = router
            .oneshot(
                axum::http::Request::builder()
                    .uri("/health/diagnostics")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let value: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(value["service_state"], "degraded_database_unconfigured");
        assert_eq!(value["operational_metrics"]["requests_total"], 1);
        let serialized = value.to_string();
        assert!(!serialized.contains("database_url"));
        assert!(!serialized.contains("127.0.0.1"));
    }
}

#[cfg(test)]
mod rate_limit_tests {
    use super::*;
    use tower::ServiceExt;

    #[test]
    fn development_community_intake_cannot_bind_a_public_interface() {
        assert!(validate_community_bind(true, "development", "127.0.0.1").is_ok());
        assert!(validate_community_bind(true, "development", "::1").is_ok());
        assert!(validate_community_bind(true, "development", "0.0.0.0").is_err());
        assert!(validate_community_bind(true, "production", "0.0.0.0").is_ok());
        assert!(validate_community_bind(false, "production", "0.0.0.0").is_ok());
    }

    #[test]
    fn production_community_role_must_differ_from_the_serving_role() {
        assert!(!super::community_pool_users_are_distinct("uec_api_runtime", "uec_api_runtime"));
        assert!(!super::community_pool_users_are_distinct("", "uec_community_runtime"));
        assert!(super::community_pool_users_are_distinct(
            "uec_api_runtime",
            "uec_community_runtime"
        ));
    }

    #[test]
    fn enabled_development_community_pilot_reuses_only_its_local_serving_url() {
        assert_eq!(
            super::effective_community_database_url(
                None,
                Some("postgresql://disposable".into()),
                true,
                "development",
            ),
            Some("postgresql://disposable".into())
        );
        assert_eq!(
            super::effective_community_database_url(
                None,
                Some("postgresql://serving".into()),
                true,
                "production",
            ),
            None
        );
        assert_eq!(
            super::effective_community_database_url(
                Some("postgresql://writer".into()),
                Some("postgresql://serving".into()),
                true,
                "production",
            ),
            Some("postgresql://writer".into())
        );
    }

    #[tokio::test]
    async fn community_failures_from_outer_limiter_are_not_cacheable() {
        let router = Router::new()
            .route(
                "/api/community/status",
                axum::routing::post(|| async { StatusCode::OK }),
            )
            .layer(axum::middleware::from_fn_with_state(
                RateLimitState {
                    limiter: Limiter::default(),
                    proxy: private_environment::parse_proxy_config("development", None, None)
                        .unwrap(),
                },
                rate_limit,
            ))
            .layer(axum::middleware::from_fn(community_no_store));
        let response = router
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/community/status")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert_eq!(response.headers()["referrer-policy"], "no-referrer");
    }
    #[test]
    fn enforces_limit_and_resets_window() {
        let limiter = Limiter::default();
        let start = Instant::now();
        for _ in 0..RATE_LIMIT {
            assert!(limiter.allow("synthetic".into(), start));
        }
        assert!(!limiter.allow("synthetic".into(), start));
        assert!(limiter.allow(
            "synthetic".into(),
            start + RATE_WINDOW + Duration::from_secs(1)
        ));
    }
    #[test]
    fn separate_keys_are_independent_and_expired_entries_cleanup() {
        let limiter = Limiter::default();
        let start = Instant::now();
        assert!(limiter.allow("a".into(), start));
        assert!(limiter.allow("b".into(), start));
        let later = start + RATE_WINDOW + Duration::from_secs(1);
        assert!(limiter.allow("c".into(), later));
        assert_eq!(limiter.0.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn distinct_socket_peers_do_not_share_default_allowance() {
        let router = Router::new()
            .route("/asset.js", get(|| async { StatusCode::OK }))
            .layer(axum::middleware::from_fn_with_state(
                RateLimitState {
                    limiter: Limiter::default(),
                    proxy: private_environment::parse_proxy_config("development", None, None)
                        .unwrap(),
                },
                rate_limit,
            ));
        let first: SocketAddr = "192.0.2.10:41000".parse().unwrap();
        let second: SocketAddr = "192.0.2.11:41000".parse().unwrap();
        for _ in 0..RATE_LIMIT {
            let mut request = Request::builder()
                .uri("/asset.js")
                .header("x-forwarded-for", "203.0.113.99")
                .body(axum::body::Body::empty())
                .unwrap();
            request.extensions_mut().insert(ConnectInfo(first));
            assert_eq!(
                router.clone().oneshot(request).await.unwrap().status(),
                StatusCode::OK
            );
        }
        let mut first_request = Request::builder()
            .uri("/asset.js")
            .body(axum::body::Body::empty())
            .unwrap();
        first_request.extensions_mut().insert(ConnectInfo(first));
        assert_eq!(
            router
                .clone()
                .oneshot(first_request)
                .await
                .unwrap()
                .status(),
            StatusCode::TOO_MANY_REQUESTS
        );
        let mut second_request = Request::builder()
            .uri("/asset.js")
            .header("x-forwarded-for", "203.0.113.99")
            .body(axum::body::Body::empty())
            .unwrap();
        second_request.extensions_mut().insert(ConnectInfo(second));
        assert_eq!(
            router.oneshot(second_request).await.unwrap().status(),
            StatusCode::OK
        );
    }

    #[tokio::test]
    async fn real_preview_pages_do_not_consume_public_client_quota() {
        let router = Router::new()
            .route("/dev/real-preview/counts", get(|| async { StatusCode::OK }))
            .route("/asset.js", get(|| async { StatusCode::OK }))
            .layer(axum::middleware::from_fn_with_state(
                RateLimitState {
                    limiter: Limiter::default(),
                    proxy: private_environment::parse_proxy_config("development", None, None)
                        .unwrap(),
                },
                rate_limit,
            ));
        let peer: SocketAddr = "127.0.0.1:41000".parse().unwrap();
        for _ in 0..(RATE_LIMIT + 1) {
            let mut request = Request::builder()
                .uri("/dev/real-preview/counts")
                .body(axum::body::Body::empty())
                .unwrap();
            request.extensions_mut().insert(ConnectInfo(peer));
            assert_eq!(
                router.clone().oneshot(request).await.unwrap().status(),
                StatusCode::OK
            );
        }
        for _ in 0..RATE_LIMIT {
            let mut request = Request::builder()
                .uri("/asset.js")
                .body(axum::body::Body::empty())
                .unwrap();
            request.extensions_mut().insert(ConnectInfo(peer));
            assert_eq!(
                router.clone().oneshot(request).await.unwrap().status(),
                StatusCode::OK
            );
        }
        let mut limited = Request::builder()
            .uri("/asset.js")
            .body(axum::body::Body::empty())
            .unwrap();
        limited.extensions_mut().insert(ConnectInfo(peer));
        assert_eq!(
            router.oneshot(limited).await.unwrap().status(),
            StatusCode::TOO_MANY_REQUESTS
        );
    }

    #[test]
    fn proxy_header_requires_explicit_trust_and_valid_ip() {
        let peer: SocketAddr = "192.0.2.10:41000".parse().unwrap();
        let mut request = Request::builder()
            .uri("/asset.js")
            .header("x-forwarded-for", "198.51.100.20, 192.0.2.10")
            .body(axum::body::Body::empty())
            .unwrap();
        request.extensions_mut().insert(ConnectInfo(peer));
        assert_eq!(
            client_key(
                &request,
                &private_environment::parse_proxy_config("development", None, None).unwrap(),
            )
            .as_deref(),
            Some("peer:192.0.2.10")
        );
        assert_eq!(
            client_key(
                &request,
                &private_environment::parse_proxy_config(
                    "production",
                    Some("true"),
                    Some("192.0.2.0/24"),
                )
                .unwrap(),
            )
            .as_deref(),
            Some("proxy:198.51.100.20")
        );

        request.headers_mut().insert(
            "x-forwarded-for",
            HeaderValue::from_static("invalid, 198.51.100.20"),
        );
        assert_eq!(
            client_key(
                &request,
                &private_environment::parse_proxy_config(
                    "production",
                    Some("true"),
                    Some("192.0.2.0/24"),
                )
                .unwrap(),
            )
            .as_deref(),
            Some("proxy:198.51.100.20")
        );

        let untrusted_peer: SocketAddr = "203.0.113.10:41000".parse().unwrap();
        request.extensions_mut().remove::<ConnectInfo<SocketAddr>>();
        request.extensions_mut().insert(ConnectInfo(untrusted_peer));
        request
            .headers_mut()
            .insert("x-forwarded-for", HeaderValue::from_static("198.51.100.20"));
        assert_eq!(
            client_key(
                &request,
                &private_environment::parse_proxy_config(
                    "production",
                    Some("true"),
                    Some("192.0.2.0/24"),
                )
                .unwrap(),
            )
            .as_deref(),
            Some("peer:203.0.113.10")
        );
    }

    #[test]
    fn proxy_identity_ignores_spoofed_prefixes_and_handles_repeated_headers() {
        let proxy = private_environment::parse_proxy_config(
            "production", Some("true"), Some("192.0.2.0/24"),
        ).unwrap();
        let mut request = Request::builder()
            .header("x-forwarded-for", "203.0.113.99")
            .header("x-forwarded-for", "198.51.100.20, 192.0.2.11")
            .body(axum::body::Body::empty()).unwrap();
        request.extensions_mut().insert(ConnectInfo("192.0.2.10:41000".parse::<SocketAddr>().unwrap()));
        assert_eq!(client_key(&request, &proxy).as_deref(), Some("proxy:198.51.100.20"));

        request.headers_mut().insert("x-forwarded-for", HeaderValue::from_static("203.0.113.99, ::ffff:198.51.100.20"));
        assert_eq!(client_key(&request, &proxy).as_deref(), Some("proxy:198.51.100.20"));
        request.headers_mut().insert("x-forwarded-for", HeaderValue::from_static("198.51.100.20, invalid"));
        assert_eq!(client_key(&request, &proxy), None);
        request.headers_mut().insert("x-forwarded-for", HeaderValue::from_static("192.0.2.11"));
        assert_eq!(client_key(&request, &proxy).as_deref(), Some("peer:192.0.2.10"));
    }

    #[tokio::test]
    async fn missing_peer_does_not_create_a_shared_allowance() {
        let router = Router::new()
            .route("/asset.js", get(|| async { StatusCode::OK }))
            .layer(axum::middleware::from_fn_with_state(
                RateLimitState {
                    limiter: Limiter::default(),
                    proxy: private_environment::parse_proxy_config("development", None, None)
                        .unwrap(),
                },
                rate_limit,
            ));
        let request = Request::builder()
            .uri("/asset.js")
            .header("x-forwarded-for", "198.51.100.20")
            .body(axum::body::Body::empty())
            .unwrap();
        assert_eq!(
            router.oneshot(request).await.unwrap().status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
    }
}
