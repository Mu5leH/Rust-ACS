use crate::cwmp;
use crate::db::{Db, DeviceListQuery};
use crate::integrations::importer;
use crate::vendor::{VendorEngine, VendorProfile};
use axum::{
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::{self, Next},
    response::IntoResponse,
    routing::{delete, get, post, put},
    Json, Router,
};
use rust_embed::RustEmbed;
use serde::Deserialize;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tower_http::cors::CorsLayer;

#[derive(RustEmbed)]
#[folder = "web/"]
struct WebAssets;

#[derive(Clone)]
pub struct AuthSession {
    pub username: String,
    pub display_name: String,
    pub role: String,
}

#[derive(Clone)]
pub struct ApiState {
    pub db: Db,
    pub vendor: VendorEngine,
    pub auth_tokens: Arc<Mutex<HashMap<String, AuthSession>>>,
    pub login_limits: Arc<Mutex<HashMap<String, LoginAttempt>>>,
    pub sessions: Arc<Mutex<HashMap<String, cwmp::CwmpSession>>>,
    pub started_at: Instant,
    pub resources: crate::resources::ResourceMonitor,
}

const LOGIN_MAX_FAILURES: u32 = 5;
const LOGIN_FAILURE_WINDOW: Duration = Duration::from_secs(15 * 60);
const LOGIN_LOCKOUT_DURATION: Duration = Duration::from_secs(15 * 60);

#[derive(Clone)]
pub struct LoginAttempt {
    pub failures: u32,
    pub first_failure: Instant,
    pub locked_until: Option<Instant>,
}

#[derive(Deserialize)]
pub struct PaginationQuery {
    pub page: Option<u32>,
    pub limit: Option<u32>,
    pub device_id: Option<String>,
    pub status: Option<String>,
    pub code: Option<String>,
}

#[derive(Deserialize)]
pub struct ParamPageQuery {
    pub page: Option<u32>,
    pub limit: Option<u32>,
    pub q: Option<String>,
}

#[derive(Deserialize)]
pub struct SetParamsReq {
    pub params: Vec<SetParamItem>,
    pub summon: Option<bool>,
}

#[derive(Deserialize)]
pub struct SetParamItem {
    pub name: String,
    pub value: String,
    pub param_type: Option<String>,
}

#[derive(Deserialize)]
pub struct QuickWifiReq {
    pub ssid: Option<String>,
    pub password: Option<String>,
    pub security_mode: Option<String>, // 11i, WPAand11i, None
    pub wlan_index: Option<u32>,       // 1..8 (default 1)
    pub enable: Option<bool>,
}

#[derive(Deserialize)]
pub struct TagReq {
    pub tag: String,
}

#[derive(Deserialize)]
pub struct DeleteObjReq {
    pub object_name: String,
}

#[derive(Deserialize)]
pub struct PushFirmwareReq {
    #[serde(default)]
    pub url: String,
    pub file_type: Option<String>,
    pub size: Option<u64>,
    #[serde(default, alias = "fileName", alias = "file_name", alias = "acs_file_id")]
    pub file_id: Option<String>,
    #[serde(default, alias = "acsUrl", alias = "acs_base_url", alias = "base_url")]
    pub acs_url: Option<String>,
}

#[derive(Deserialize)]
pub struct PingDiagReq {
    pub host: String,
    pub count: Option<u32>,
}

#[derive(Deserialize)]
pub struct TraceRouteReq {
    pub host: String,
    #[serde(default, alias = "maxHops")]
    pub max_hops: Option<u32>,
    #[serde(default)]
    pub tries: Option<u32>,
    #[serde(default, alias = "timeoutMs")]
    pub timeout_ms: Option<u32>,
}

#[derive(Deserialize)]
pub struct AddWanReq {
    pub slot_type: String,           // WANPPPConnection or WANIPConnection
    pub wan_conn_dev: Option<u32>,   // default 1
    pub slot_index: Option<u32>,     // 1..4 (used for SetParameterValues)
    pub create_new_object: Option<bool>,
    pub conn_mode: String,           // IP_Routed, PPPoE_Routed, PPPoE_Bridged, IP_Bridged
    pub service_list: String,        // INTERNET, TR069,INTERNET, Other
    pub vlan_id: Option<String>,
    pub pppoe_user: Option<String>,
    pub pppoe_pass: Option<String>,
    pub bind_interfaces: Option<String>, // comma-separated LAN/WLAN interfaces
    pub is_f670l: Option<bool>,
    pub dhcp_enable: Option<bool>,       // enable/disable DHCP service on bound LAN/SSID
}

#[derive(Deserialize)]
pub struct AddPortMappingReq {
    #[serde(default)]
    pub wan_base: String,
    #[serde(default)]
    pub object_path: Option<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub protocol: String,
    pub external_port: u32,
    pub internal_port: u32,
    pub internal_client: String,
    #[serde(default)]
    pub external_port_end: Option<u32>,
    #[serde(default)]
    pub internal_port_end: Option<u32>,
    #[serde(default)]
    pub remote_host: String,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Deserialize)]
pub struct ImportGenieReq {
    pub nbi_url: String,
}

#[derive(Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct CreateUserReq {
    pub username: String,
    #[serde(default)]
    pub display_name: String,
    pub password: String,
    pub role: String,
    pub enabled: Option<bool>,
}

#[derive(Deserialize)]
pub struct UpdateUserReq {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    pub role: String,
    pub enabled: Option<bool>,
}

#[derive(Deserialize)]
pub struct BulkDeleteStrReq {
    pub ids: Vec<String>,
}

pub fn admin_router(state: ApiState) -> Router {
    let max_upload_bytes: usize = std::env::var("ACS_FILE_MAX_BYTES")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: usize| v.clamp(1024 * 1024, 1024 * 1024 * 1024))
        .unwrap_or(128 * 1024 * 1024);
    Router::new()
        .route("/api/health", get(health))
        .route("/api/resources", get(get_resources))
        .route("/metrics", get(metrics))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/branding", get(get_branding))
        .route("/api/users", get(list_users).post(create_user))
        .route(
            "/api/users/{username}",
            put(update_user).delete(delete_user),
        )
        .route("/api/logo", get(get_logo).delete(delete_logo))
        .route("/api/upload-logo", post(upload_logo))
        .route("/api/stats", get(get_stats))
        .route("/api/profiles", get(list_profiles).post(create_profile))
        .route(
            "/api/profiles/{id}",
            put(update_profile).delete(delete_profile),
        )
        .route("/api/devices", get(list_devices))
        .route("/api/devices/bulk-delete", post(bulk_delete_devices))
        .route("/api/devices/bulk-superuser", post(bulk_set_superuser))
        .route("/api/devices/bulk-user", post(bulk_set_regular_user))
        .route("/api/devices/bulk-wan-user", post(bulk_set_wan_user))
        .route("/api/devices/bulk-inform-interval", post(bulk_set_inform_interval))
        .route("/api/devices/bulk-acs-url", post(bulk_set_acs_url))
        .route("/api/devices/{id}", get(get_device_detail).delete(delete_device_api))
        .route("/api/devices/{id}/summon", post(summon_device))
        .route("/api/devices/{id}/refresh", post(refresh_device))
        .route("/api/devices/{id}/full-scan", post(full_scan_device))
        .route("/api/devices/{id}/ping", post(ping_diag_device))
        .route("/api/devices/{id}/traceroute", post(traceroute_diag_device))
        .route("/api/devices/{id}/reboot", post(reboot_device))
        .route("/api/devices/{id}/factory-reset", post(factory_reset_device))
        .route("/api/devices/{id}/delete-object", post(delete_device_object))
        .route("/api/devices/{id}/download", post(push_firmware_device))
        .route("/api/devices/{id}/tasks/clear", post(clear_pending_tasks_api))
        .route("/api/devices/{id}/tags", post(add_device_tag))
        .route("/api/devices/{id}/tags/{tag}", delete(remove_device_tag))
        .route("/api/devices/{id}/params", get(get_device_params_page).post(set_device_params))
        .route(
            "/api/devices/{id}/attributes",
            get(get_device_attributes).post(set_device_attributes),
        )
        .route("/api/devices/{id}/wifi", post(quick_update_wifi))
        .route("/api/devices/{id}/add-wan", post(add_wan_config))
        .route("/api/devices/{id}/add-port-mapping", post(add_port_mapping))
        .route("/api/devices/{id}/update-port-mapping", post(update_port_mapping))
        .route("/api/devices/{id}/cr-creds", post(save_device_cr_creds))
        .route("/api/acs/presets", get(acs_list_presets).post(acs_save_preset))
        .route("/api/acs/presets/{id}", delete(acs_delete_preset))
        .route("/api/acs/provisions", get(acs_list_provisions).post(acs_save_provision))
        .route("/api/acs/provisions/{id}", delete(acs_delete_provision))
        .route("/api/acs/virtual_parameters", get(acs_list_vparams).post(acs_save_vparam))
        .route("/api/acs/virtual_parameters/{id}", delete(acs_delete_vparam))
        .route("/api/acs/files", get(acs_list_files))
        .route(
            "/api/acs/files/{id}",
            delete(acs_delete_file).post(acs_upload_file),
        )
        .route("/api/tasks", get(list_tasks))
        .route("/api/tasks/{id}", delete(cancel_task_api))
        .route("/api/faults", get(list_faults).delete(clear_faults))
        .route("/api/settings", get(get_settings).post(save_settings))
        .route("/api/import/genieacs", post(import_genieacs))
        .route("/", get(serve_admin_index))
        .route("/{*path}", get(serve_static))
        .layer(DefaultBodyLimit::max(max_upload_bytes))
        .layer(middleware::from_fn_with_state(state.clone(), require_admin_auth))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn require_admin_auth(
    State(st): State<ApiState>,
    req: Request,
    next: Next,
) -> impl IntoResponse {
    let path = req.uri().path().to_string();
    let method = req.method().clone();
    let is_protected_api = path.starts_with("/api/")
        && path != "/api/health"
        && path != "/api/logo"
        && path != "/api/branding"
        && !path.starts_with("/api/auth/");

    if is_protected_api {
        let s = st.db.get_all_settings().unwrap_or_default();
        let auth_enabled = s.get("auth_enabled").map(|v| v == "true").unwrap_or(false);
        if auth_enabled {
            let session = extract_auth_cookie(req.headers())
                .and_then(|tok| st.auth_tokens.lock().unwrap().get(&tok).cloned());
            let Some(session) = session else {
                return (
                    StatusCode::UNAUTHORIZED,
                    Json(serde_json::json!({ "ok": false, "error": "Unauthorized — silakan login terlebih dahulu" })),
                )
                    .into_response();
            };

            let is_admin_only = path == "/api/settings"
                || path.starts_with("/api/users")
                || path.starts_with("/api/import/")
                || path == "/api/upload-logo"
                || (path == "/api/logo" && method != axum::http::Method::GET)
                || (path.starts_with("/api/profiles")
                    && method != axum::http::Method::GET
                    && method != axum::http::Method::HEAD);

            if is_admin_only && session.role != "admin" {
                return (
                    StatusCode::FORBIDDEN,
                    Json(serde_json::json!({
                        "ok": false,
                        "error": "Akses ditolak — hanya admin yang dapat mengakses fitur ini"
                    })),
                )
                    .into_response();
            }

            let is_read_only_method = matches!(
                method,
                axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
            );
            if session.role != "admin" && session.role != "operator" && !is_read_only_method {
                return (
                    StatusCode::FORBIDDEN,
                    Json(serde_json::json!({
                        "ok": false,
                        "error": "Akses ditolak — role viewer hanya dapat melihat data"
                    })),
                )
                    .into_response();
            }
        }
    }
    next.run(req).await
}

async fn run_blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> anyhow::Result<T> + Send + 'static,
{
    match tokio::task::spawn_blocking(f).await {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(err)) => Err(err.to_string()),
        Err(err) => Err(format!("database worker error: {err}")),
    }
}

async fn health(State(st): State<ApiState>) -> impl IntoResponse {
    let db = st.db.clone();
    let sessions_active = st.sessions.lock().map(|m| m.len()).unwrap_or(0);
    let uptime_seconds = st.started_at.elapsed().as_secs();
    match run_blocking(move || db.ops_metrics()).await {
        Ok(metrics) => {
            let mut tasks = serde_json::Map::new();
            for status in [
                "pending",
                "running",
                "waiting_transfer",
                "done",
                "failed",
                "cancelled",
            ] {
                let value = metrics
                    .get(&format!("tasks_{}", status))
                    .copied()
                    .unwrap_or(0);
                tasks.insert(status.to_string(), serde_json::json!(value));
            }
            let devices = serde_json::json!({
                "total": metrics.get("devices_total").copied().unwrap_or(0),
                "online": metrics.get("devices_online").copied().unwrap_or(0),
                "offline": metrics.get("devices_offline").copied().unwrap_or(0),
                "active": metrics.get("devices_active").copied().unwrap_or(0),
                "stale": metrics.get("devices_stale").copied().unwrap_or(0),
                "pending_tasks": metrics.get("devices_pending_tasks").copied().unwrap_or(0),
            });
            (
                StatusCode::OK,
                Json(serde_json::json!({
                    "status": "ok",
                    "app": "rust-acs",
                    "version": env!("CARGO_PKG_VERSION"),
                    "db": "ok",
                    "tasks": tasks,
                    "devices": devices,
                    "sessions_active": sessions_active,
                    "uptime_seconds": uptime_seconds
                })),
            )
        }
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({
                "status": "degraded",
                "app": "rust-acs",
                "version": env!("CARGO_PKG_VERSION"),
                "db": "error",
                "error": e,
                "sessions_active": sessions_active,
                "uptime_seconds": uptime_seconds
            })),
        ),
    }
}

async fn metrics(State(st): State<ApiState>) -> impl IntoResponse {
    let db = st.db.clone();
    match run_blocking(move || db.ops_metrics()).await {
        Ok(metrics) => {
            let sessions_active = st.sessions.lock().map(|m| m.len()).unwrap_or(0);
            let uptime_seconds = st.started_at.elapsed().as_secs();
            let mut keys: Vec<String> = metrics.keys().cloned().collect();
            keys.sort();
            let mut out = String::new();
            out.push_str("# HELP rust_acs_info Rust-ACS build info\n");
            out.push_str("# TYPE rust_acs_info gauge\n");
            out.push_str(&format!(
                "rust_acs_info{{version=\"{}\"}} 1\n",
                env!("CARGO_PKG_VERSION")
            ));
            for key in keys {
                let value = metrics.get(&key).copied().unwrap_or(0);
                out.push_str(&format!(
                    "# TYPE rust_acs_{} gauge\nrust_acs_{} {}\n",
                    key, key, value
                ));
            }
            out.push_str("# TYPE rust_acs_cwmp_sessions_active gauge\n");
            out.push_str(&format!(
                "rust_acs_cwmp_sessions_active {}\n",
                sessions_active
            ));
            out.push_str("# TYPE rust_acs_uptime_seconds gauge\n");
            out.push_str(&format!("rust_acs_uptime_seconds {}\n", uptime_seconds));

            let resources = st.resources.latest_or_sample();
            let resource_gauges: [(&str, &str, f64); 22] = [
                (
                    "system_cpu_percent",
                    "Server-wide CPU usage percentage",
                    resources.server.cpu_percent,
                ),
                (
                    "system_cpu_cores",
                    "Number of CPU cores",
                    resources.server.cpu_cores as f64,
                ),
                (
                    "system_load1",
                    "1-minute load average",
                    resources.server.load_average[0],
                ),
                (
                    "system_load5",
                    "5-minute load average",
                    resources.server.load_average[1],
                ),
                (
                    "system_load15",
                    "15-minute load average",
                    resources.server.load_average[2],
                ),
                (
                    "system_memory_total_bytes",
                    "Total system memory in bytes",
                    resources.server.memory_total_bytes as f64,
                ),
                (
                    "system_memory_used_bytes",
                    "Used system memory in bytes",
                    resources.server.memory_used_bytes as f64,
                ),
                (
                    "system_memory_percent",
                    "System memory usage percentage",
                    resources.server.memory_percent,
                ),
                (
                    "system_swap_used_bytes",
                    "Used swap in bytes",
                    resources.server.swap_used_bytes as f64,
                ),
                (
                    "system_uptime_seconds",
                    "Server uptime in seconds",
                    resources.server.uptime_seconds as f64,
                ),
                (
                    "process_cpu_percent",
                    "Rust-ACS process CPU usage as percentage of total server CPU capacity",
                    resources.app.cpu_percent,
                ),
                (
                    "process_cpu_per_core_percent",
                    "Rust-ACS process CPU usage relative to one CPU core (can exceed 100)",
                    resources.app.cpu_per_core_percent,
                ),
                (
                    "process_resident_memory_bytes",
                    "Rust-ACS process resident memory in bytes",
                    resources.app.memory_rss_bytes as f64,
                ),
                (
                    "process_virtual_memory_bytes",
                    "Rust-ACS process virtual memory in bytes",
                    resources.app.memory_virtual_bytes as f64,
                ),
                (
                    "process_threads",
                    "Rust-ACS process thread count",
                    resources.app.threads as f64,
                ),
                (
                    "process_open_fds",
                    "Rust-ACS process open file descriptors",
                    resources.app.open_fds as f64,
                ),
                (
                    "process_io_read_bytes",
                    "Rust-ACS process bytes read",
                    resources.app.io_read_bytes as f64,
                ),
                (
                    "process_io_write_bytes",
                    "Rust-ACS process bytes written",
                    resources.app.io_write_bytes as f64,
                ),
                (
                    "disk_used_bytes",
                    "Used disk space in bytes on the database filesystem",
                    resources.disk.used_bytes as f64,
                ),
                (
                    "disk_total_bytes",
                    "Total disk space in bytes on the database filesystem",
                    resources.disk.total_bytes as f64,
                ),
                (
                    "database_size_bytes",
                    "SQLite database size including WAL in bytes",
                    resources.database.total_size_bytes as f64,
                ),
                (
                    "network_receive_bytes_total",
                    "Total bytes received on non-loopback interfaces",
                    resources.network.rx_bytes as f64,
                ),
            ];
            for (name, help, value) in resource_gauges {
                out.push_str(&format!("# HELP rust_acs_{} {}\n", name, help));
                out.push_str(&format!("# TYPE rust_acs_{} gauge\n", name));
                out.push_str(&format!("rust_acs_{} {}\n", name, value));
            }
            out.push_str("# HELP rust_acs_network_transmit_bytes_total Total bytes transmitted on non-loopback interfaces\n");
            out.push_str("# TYPE rust_acs_network_transmit_bytes_total gauge\n");
            out.push_str(&format!(
                "rust_acs_network_transmit_bytes_total {}\n",
                resources.network.tx_bytes
            ));
            (
                [(
                    header::CONTENT_TYPE,
                    "text/plain; version=0.0.4; charset=utf-8",
                )],
                out,
            )
                .into_response()
        }
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            format!("# error: {}\n", e),
        )
            .into_response(),
    }
}

async fn get_resources(State(st): State<ApiState>) -> impl IntoResponse {
    let monitor = st.resources.clone();
    match tokio::task::spawn_blocking(move || monitor.report()).await {
        Ok(report) => (StatusCode::OK, Json(serde_json::to_value(report).unwrap())),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("resource monitor error: {err}") })),
        ),
    }
}

async fn get_stats(State(st): State<ApiState>) -> impl IntoResponse {
    let db = st.db.clone();
    match run_blocking(move || db.stats()).await {
        Ok(s) => (StatusCode::OK, Json(serde_json::to_value(s).unwrap())),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn list_profiles(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.vendor.list_profiles())
}

async fn create_profile(
    State(st): State<ApiState>,
    Json(profile): Json<VendorProfile>,
) -> (StatusCode, Json<serde_json::Value>) {
    match st.vendor.create_profile(profile) {
        Ok(profile) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "profile": profile })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": error })),
        ),
    }
}

async fn update_profile(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(profile): Json<VendorProfile>,
) -> (StatusCode, Json<serde_json::Value>) {
    match st.vendor.update_profile(&id, profile) {
        Ok(profile) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "profile": profile })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": error })),
        ),
    }
}

async fn delete_profile(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> (StatusCode, Json<serde_json::Value>) {
    match st.vendor.delete_profile(&id) {
        Ok(()) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": error })),
        ),
    }
}

async fn list_devices(
    State(st): State<ApiState>,
    Query(q): Query<DeviceListQuery>,
) -> impl IntoResponse {
    let db = st.db.clone();
    let result = run_blocking(move || -> anyhow::Result<serde_json::Value> {
        let page = db.list_devices_page(&q)?;
        let ids: Vec<String> = page.page.items.iter().map(|d| d.id.clone()).collect();
        let meta = db.device_runtime_meta(&ids)?;
        let mut value = serde_json::to_value(&page)?;
        if let Some(items) = value.get_mut("items").and_then(|v| v.as_array_mut()) {
            for item in items.iter_mut() {
                let Some(id) = item.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()) else {
                    continue;
                };
                if let Some(m) = meta.get(&id) {
                    if let Some(obj) = item.as_object_mut() {
                        obj.insert("pending_tasks".to_string(), serde_json::json!(m.pending_tasks));
                        obj.insert(
                            "last_cwmp_request".to_string(),
                            serde_json::json!(m.last_cwmp_request),
                        );
                        obj.insert(
                            "periodic_inform_interval".to_string(),
                            serde_json::json!(m.periodic_inform_interval),
                        );
                    }
                }
            }
        }
        Ok(value)
    })
    .await;
    match result {
        Ok(page) => (StatusCode::OK, Json(page)),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn get_device_detail(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let db = st.db.clone();
    let vendor = st.vendor.clone();
    let device_id = id.clone();
    let result = run_blocking(move || -> anyhow::Result<Option<serde_json::Value>> {
        let Some(dev) = db.get_device(&device_id)? else {
            return Ok(None);
        };
        let params = db.get_device_params_list(&device_id).unwrap_or_default();
        let tasks = db.list_tasks(Some(&device_id)).unwrap_or_default();
        let thresholds = db.get_rx_thresholds().unwrap_or_default();
        let profile = vendor.profile_for_device(&dev.oui, &dev.manufacturer, &dev.model_name);
        let settings = db.get_all_settings().unwrap_or_default();
        let parameter_attributes = settings
            .get(&format!("param_attributes::{}", device_id))
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .unwrap_or_else(|| serde_json::json!({}));
        let rpc_methods = settings
            .get(&format!("rpc_methods::{}", device_id))
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .unwrap_or_else(|| serde_json::json!([]));
        let inform_event_history = settings
            .get(&format!("inform_event_history::{}", device_id))
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .unwrap_or_else(|| serde_json::json!([]));
        let cwmp_requests = db.list_cwmp_requests(&device_id).unwrap_or_default();
        Ok(Some(serde_json::json!({
            "device": dev,
            "parameters": params,
            "tasks": tasks,
            "thresholds": thresholds,
            "profile": profile,
            "parameter_attributes": parameter_attributes,
            "rpc_methods": rpc_methods,
            "inform_event_history": inform_event_history,
            "cwmp_requests": cwmp_requests
        })))
    })
    .await;

    match result {
        Ok(Some(value)) => (StatusCode::OK, Json(value)),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Device not found" })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn get_device_params_page(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Query(q): Query<ParamPageQuery>,
) -> impl IntoResponse {
    let db = st.db.clone();
    match run_blocking(move || {
        db.get_device_params_page(&id, q.q.as_deref(), q.page, q.limit)
    })
    .await
    {
        Ok(page) => (StatusCode::OK, Json(serde_json::to_value(page).unwrap())),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn delete_device_api(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match st.db.delete_device(&id) {
        Ok(_) => (StatusCode::OK, Json(serde_json::json!({ "ok": true }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

async fn bulk_delete_devices(
    State(st): State<ApiState>,
    Json(req): Json<BulkDeleteStrReq>,
) -> impl IntoResponse {
    match st.db.delete_devices_bulk(&req.ids) {
        Ok(cnt) => (StatusCode::OK, Json(serde_json::json!({ "ok": true, "deleted": cnt }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

fn default_true() -> bool {
    true
}

fn queue_full_response(e: anyhow::Error) -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::TOO_MANY_REQUESTS,
        Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
    )
}

#[derive(Deserialize)]
struct BulkSuperUserReq {
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    target: String,
    #[serde(default = "default_true")]
    summon: bool,
}

async fn bulk_set_superuser(
    State(st): State<ApiState>,
    Json(req): Json<BulkSuperUserReq>,
) -> impl IntoResponse {
    let settings = st.db.get_all_settings().unwrap_or_default();
    let enabled = settings
        .get("bulk_superuser_enabled")
        .map(|v| v == "true")
        .unwrap_or(false);
    if !enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Fitur Ganti SuperUser Massal masih Nonaktif. Aktifkan & simpan dulu di form."
            })),
        );
    }

    let username = if !req.username.trim().is_empty() {
        req.username.trim().to_string()
    } else {
        settings
            .get("bulk_superuser_user")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    let password = if !req.password.trim().is_empty() {
        req.password.trim().to_string()
    } else {
        settings
            .get("bulk_superuser_pass")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };

    if username.is_empty() && password.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Isi minimal Username atau Password SuperAdmin baru terlebih dahulu."
            })),
        );
    }

    let target = if !req.target.trim().is_empty() {
        req.target.trim().to_string()
    } else {
        settings
            .get("bulk_superuser_target")
            .cloned()
            .unwrap_or_else(|| "online".to_string())
    };

    let all_devs = st.db.list_devices(None).unwrap_or_default();
    let mut queued = 0usize;
    let mut to_summon: Vec<(String, String, String)> = Vec::new();

    for d in &all_devs {
        let is_online = crate::db::is_recent_rfc3339(&d.last_inform, 600);

        let matched = match target.as_str() {
            "all" => true,
            "online" => is_online,
            vendor => d.vendor_profile == vendor,
        };
        if !matched {
            continue;
        }

        let pmap = st.db.get_device_params_map(&d.id).unwrap_or_default();
        let updates = cwmp::resolve_superuser_params(&d.vendor_profile, &pmap, &username, &password);
        if updates.is_empty() {
            continue;
        }

        if st
            .db
            .enqueue_task(&d.id, "set_params", &serde_json::json!({ "params": updates }))
            .is_ok()
        {
            queued += 1;
            if req.summon && !d.connection_request_url.trim().is_empty() {
                to_summon.push((
                    d.connection_request_url.clone(),
                    d.connection_request_user.clone(),
                    d.connection_request_pass.clone(),
                ));
            }
        }
    }

    let summon_dispatched = to_summon.len();
    if !to_summon.is_empty() {
        tokio::spawn(async move {
            let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
            let mut handles = Vec::new();
            for (url, u, p) in to_summon {
                let permit = sem.clone().acquire_owned().await;
                if let Ok(permit) = permit {
                    handles.push(tokio::spawn(async move {
                        let _p = permit;
                        let _ = cwmp::summon_device(&url, &u, &p).await;
                    }));
                }
            }
            for h in handles {
                let _ = h.await;
            }
        });
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "queued": queued,
            "summon_dispatched": summon_dispatched,
            "total_devices": all_devs.len(),
            "target": target,
            "message": format!("Berhasil antrekan ganti SuperUser ke {} ONT ({} Summon berjalan di background)", queued, summon_dispatched)
        })),
    )
}

#[derive(Deserialize)]
struct BulkRegularUserReq {
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    target: String,
    #[serde(default = "default_true")]
    summon: bool,
}

async fn bulk_set_regular_user(
    State(st): State<ApiState>,
    Json(req): Json<BulkRegularUserReq>,
) -> impl IntoResponse {
    let settings = st.db.get_all_settings().unwrap_or_default();
    let enabled = settings
        .get("bulk_user_enabled")
        .map(|v| v == "true")
        .unwrap_or(false);
    if !enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Fitur Ganti User Biasa Massal masih Nonaktif. Aktifkan & simpan dulu di form."
            })),
        );
    }

    let username = if !req.username.trim().is_empty() {
        req.username.trim().to_string()
    } else {
        settings
            .get("bulk_user_user")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    let password = if !req.password.trim().is_empty() {
        req.password.trim().to_string()
    } else {
        settings
            .get("bulk_user_pass")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };

    if username.is_empty() && password.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Isi minimal Username atau Password User Biasa baru terlebih dahulu."
            })),
        );
    }

    let target = if !req.target.trim().is_empty() {
        req.target.trim().to_string()
    } else {
        settings
            .get("bulk_user_target")
            .cloned()
            .unwrap_or_else(|| "online".to_string())
    };

    let all_devs = st.db.list_devices(None).unwrap_or_default();
    let mut queued = 0usize;
    let mut to_summon: Vec<(String, String, String)> = Vec::new();

    for d in &all_devs {
        let is_online = crate::db::is_recent_rfc3339(&d.last_inform, 600);

        let matched = match target.as_str() {
            "all" => true,
            "online" => is_online,
            vendor => d.vendor_profile == vendor,
        };
        if !matched {
            continue;
        }

        let pmap = st.db.get_device_params_map(&d.id).unwrap_or_default();
        let updates = cwmp::resolve_regular_user_params(&d.vendor_profile, &pmap, &username, &password);
        if updates.is_empty() {
            continue;
        }

        if st
            .db
            .enqueue_task(&d.id, "set_params", &serde_json::json!({ "params": updates }))
            .is_ok()
        {
            queued += 1;
            if req.summon && !d.connection_request_url.trim().is_empty() {
                to_summon.push((
                    d.connection_request_url.clone(),
                    d.connection_request_user.clone(),
                    d.connection_request_pass.clone(),
                ));
            }
        }
    }

    let summon_dispatched = to_summon.len();
    if !to_summon.is_empty() {
        tokio::spawn(async move {
            let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
            let mut handles = Vec::new();
            for (url, u, p) in to_summon {
                let permit = sem.clone().acquire_owned().await;
                if let Ok(permit) = permit {
                    handles.push(tokio::spawn(async move {
                        let _p = permit;
                        let _ = cwmp::summon_device(&url, &u, &p).await;
                    }));
                }
            }
            for h in handles {
                let _ = h.await;
            }
        });
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "queued": queued,
            "summon_dispatched": summon_dispatched,
            "total_devices": all_devs.len(),
            "target": target,
            "message": format!("Berhasil antrekan ganti User Biasa ke {} ONT ({} Summon berjalan di background)", queued, summon_dispatched)
        })),
    )
}

#[derive(Deserialize)]
struct BulkWanUserReq {
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    target: String,
    #[serde(default = "default_true")]
    summon: bool,
}

async fn bulk_set_wan_user(
    State(st): State<ApiState>,
    Json(req): Json<BulkWanUserReq>,
) -> impl IntoResponse {
    let settings = st.db.get_all_settings().unwrap_or_default();
    let enabled = settings
        .get("bulk_wan_user_enabled")
        .map(|v| v == "true")
        .unwrap_or(false);
    if !enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Fitur Ganti WAN Remote User Massal masih Nonaktif. Aktifkan & simpan dulu di form."
            })),
        );
    }

    let username = if !req.username.trim().is_empty() {
        req.username.trim().to_string()
    } else {
        settings
            .get("bulk_wan_user_user")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    let password = if !req.password.trim().is_empty() {
        req.password.trim().to_string()
    } else {
        settings
            .get("bulk_wan_user_pass")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };

    if username.is_empty() && password.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Isi minimal Username atau Password WAN Remote User baru terlebih dahulu."
            })),
        );
    }

    let target = if !req.target.trim().is_empty() {
        req.target.trim().to_string()
    } else {
        settings
            .get("bulk_wan_user_target")
            .cloned()
            .unwrap_or_else(|| "online".to_string())
    };

    let all_devs = st.db.list_devices(None).unwrap_or_default();
    let mut queued = 0usize;
    let mut to_summon: Vec<(String, String, String)> = Vec::new();

    for d in &all_devs {
        let is_online = crate::db::is_recent_rfc3339(&d.last_inform, 600);

        let matched = match target.as_str() {
            "all" => true,
            "online" => is_online,
            vendor => d.vendor_profile == vendor,
        };
        if !matched {
            continue;
        }

        let pmap = st.db.get_device_params_map(&d.id).unwrap_or_default();
        let updates = cwmp::resolve_wan_user_params(&d.vendor_profile, &pmap, &username, &password);
        if updates.is_empty() {
            continue;
        }

        if st
            .db
            .enqueue_task(&d.id, "set_params", &serde_json::json!({ "params": updates }))
            .is_ok()
        {
            queued += 1;
            if req.summon && !d.connection_request_url.trim().is_empty() {
                to_summon.push((
                    d.connection_request_url.clone(),
                    d.connection_request_user.clone(),
                    d.connection_request_pass.clone(),
                ));
            }
        }
    }

    let summon_dispatched = to_summon.len();
    if !to_summon.is_empty() {
        tokio::spawn(async move {
            let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
            let mut handles = Vec::new();
            for (url, u, p) in to_summon {
                let permit = sem.clone().acquire_owned().await;
                if let Ok(permit) = permit {
                    handles.push(tokio::spawn(async move {
                        let _p = permit;
                        let _ = cwmp::summon_device(&url, &u, &p).await;
                    }));
                }
            }
            for h in handles {
                let _ = h.await;
            }
        });
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "queued": queued,
            "summon_dispatched": summon_dispatched,
            "total_devices": all_devs.len(),
            "target": target,
            "message": format!("Berhasil antrekan ganti WAN Remote User ke {} ONT ({} Summon berjalan di background)", queued, summon_dispatched)
        })),
    )
}

#[derive(Deserialize)]
struct BulkInformReq {
    interval: u32,
    #[serde(default)]
    target: String,
    #[serde(default = "default_true")]
    summon: bool,
}

async fn bulk_set_inform_interval(
    State(st): State<ApiState>,
    Json(req): Json<BulkInformReq>,
) -> impl IntoResponse {
    let sec = req.interval.clamp(30, 86400);
    let target = if req.target.trim().is_empty() {
        "online"
    } else {
        req.target.trim()
    };

    let all_devs = st.db.list_devices(None).unwrap_or_default();
    let mut queued = 0usize;
    let mut to_summon: Vec<(String, String, String)> = Vec::new();

    for d in &all_devs {
        let is_online = crate::db::is_recent_rfc3339(&d.last_inform, 600);
        if target == "online" && !is_online {
            continue;
        }
        let prefix = if d.data_model == "TR-181" {
            "Device.ManagementServer"
        } else {
            "InternetGatewayDevice.ManagementServer"
        };
        let updates = vec![
            serde_json::json!({ "name": format!("{}.PeriodicInformEnable", prefix), "value": "true", "type": "xsd:boolean" }),
            serde_json::json!({ "name": format!("{}.PeriodicInformInterval", prefix), "value": sec.to_string(), "type": "xsd:unsignedInt" }),
        ];
        if st
            .db
            .enqueue_task(&d.id, "set_params", &serde_json::json!({ "params": updates }))
            .is_ok()
        {
            queued += 1;
            if req.summon && !d.connection_request_url.trim().is_empty() {
                to_summon.push((
                    d.connection_request_url.clone(),
                    d.connection_request_user.clone(),
                    d.connection_request_pass.clone(),
                ));
            }
        }
    }

    let summon_dispatched = to_summon.len();
    if !to_summon.is_empty() {
        tokio::spawn(async move {
            let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
            let mut handles = Vec::new();
            for (url, u, p) in to_summon {
                if let Ok(permit) = sem.clone().acquire_owned().await {
                    handles.push(tokio::spawn(async move {
                        let _p = permit;
                        let _ = cwmp::summon_device(&url, &u, &p).await;
                    }));
                }
            }
            for h in handles {
                let _ = h.await;
            }
        });
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "interval": sec,
            "queued": queued,
            "summon_dispatched": summon_dispatched,
            "message": format!("Interval {} detik diantrekan ke {} ONT ({} Summon di background)", sec, queued, summon_dispatched)
        })),
    )
}

#[derive(Deserialize)]
struct BulkAcsUrlReq {
    #[serde(default)]
    url: String,
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    target: String,
    #[serde(default = "default_true")]
    summon: bool,
}

async fn bulk_set_acs_url(
    State(st): State<ApiState>,
    Json(req): Json<BulkAcsUrlReq>,
) -> impl IntoResponse {
    let settings = st.db.get_all_settings().unwrap_or_default();
    let enabled = settings
        .get("bulk_acs_url_enabled")
        .map(|v| v == "true")
        .unwrap_or(false);
    if !enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Fitur Ubah URL TR-069 Massal masih Nonaktif. Aktifkan & simpan dulu di form."
            })),
        );
    }

    let url = if !req.url.trim().is_empty() {
        req.url.trim().to_string()
    } else {
        settings
            .get("bulk_acs_url")
            .cloned()
            .unwrap_or_default()
            .trim()
            .to_string()
    };
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "URL TR-069 wajib diawali http:// atau https:// (contoh: http://192.168.8.8:7547/)"
            })),
        );
    }

    let acs_user = if !req.username.trim().is_empty() {
        req.username.trim().to_string()
    } else {
        settings.get("bulk_acs_user").cloned().unwrap_or_default().trim().to_string()
    };
    let acs_pass = if !req.password.trim().is_empty() {
        req.password.trim().to_string()
    } else {
        settings.get("bulk_acs_pass").cloned().unwrap_or_default().trim().to_string()
    };
    let target = if !req.target.trim().is_empty() {
        req.target.trim().to_string()
    } else {
        settings
            .get("bulk_acs_url_target")
            .cloned()
            .unwrap_or_else(|| "online".to_string())
    };

    let all_devs = st.db.list_devices(None).unwrap_or_default();
    let mut queued = 0usize;
    let mut to_summon: Vec<(String, String, String)> = Vec::new();

    for d in &all_devs {
        let is_online = crate::db::is_recent_rfc3339(&d.last_inform, 600);
        let matched = match target.as_str() {
            "all" => true,
            "online" => is_online,
            vendor => d.vendor_profile == vendor,
        };
        if !matched {
            continue;
        }
        let prefix = if d.data_model == "TR-181" {
            "Device.ManagementServer"
        } else {
            "InternetGatewayDevice.ManagementServer"
        };
        let mut updates = vec![
            serde_json::json!({ "name": format!("{}.URL", prefix), "value": url, "type": "xsd:string" }),
        ];
        if !acs_user.is_empty() {
            updates.push(serde_json::json!({ "name": format!("{}.Username", prefix), "value": acs_user, "type": "xsd:string" }));
        }
        if !acs_pass.is_empty() {
            updates.push(serde_json::json!({ "name": format!("{}.Password", prefix), "value": acs_pass, "type": "xsd:string" }));
        }
        if st
            .db
            .enqueue_task(&d.id, "set_params", &serde_json::json!({ "params": updates }))
            .is_ok()
        {
            queued += 1;
            if req.summon && !d.connection_request_url.trim().is_empty() {
                to_summon.push((
                    d.connection_request_url.clone(),
                    d.connection_request_user.clone(),
                    d.connection_request_pass.clone(),
                ));
            }
        }
    }

    let summon_dispatched = to_summon.len();
    if !to_summon.is_empty() {
        tokio::spawn(async move {
            let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
            let mut handles = Vec::new();
            for (u_url, u, p) in to_summon {
                if let Ok(permit) = sem.clone().acquire_owned().await {
                    handles.push(tokio::spawn(async move {
                        let _p = permit;
                        let _ = cwmp::summon_device(&u_url, &u, &p).await;
                    }));
                }
            }
            for h in handles {
                let _ = h.await;
            }
        });
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "url": url,
            "queued": queued,
            "summon_dispatched": summon_dispatched,
            "message": format!("URL TR-069 ({}) diantrekan ke {} ONT ({} Summon di background)", url, queued, summon_dispatched)
        })),
    )
}

async fn summon_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    match cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    {
        Ok(msg) => (StatusCode::OK, Json(serde_json::json!({ "ok": true, "message": msg }))),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "ok": false, "error": err })),
        ),
    }
}

async fn refresh_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let mut last_tid = String::new();
    // Manual refresh must re-probe the WLAN subtree even if an old transient
    // 9005 fault previously marked it unsupported; otherwise clients/config
    // would stay frozen indefinitely.
    cwmp::clear_wlan_unsupported_subtrees(&st.db, &id);
    let unsupported = cwmp::get_unsupported_subtrees(&st.db, &id);
    for subtree in st.vendor.refresh_subtrees_for(&dev.data_model) {
        if unsupported.contains(&subtree) {
            continue;
        }
        if let Ok(tid) = st
            .db
            .enqueue_task(&id, "get_params", &serde_json::json!({ "paths": [subtree] }))
        {
            last_tid = tid;
        }
    }
    let summon_res = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await;
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": last_tid,
            "summon": summon_res.unwrap_or_else(|e| format!("Queued (summon note: {})", e))
        })),
    )
}

async fn reboot_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let tid = match st.db.enqueue_task(&id, "reboot", &serde_json::json!({})) {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon_res = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await;
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "summon": summon_res.unwrap_or_else(|e| format!("Queued (summon note: {})", e))
        })),
    )
}

/// Normalize UI/API values to the lexical form declared by the parameter's XSD
/// type. FiberHome (and several other ONTs) reject boolean `Enable` updates when
/// they are sent as plain xsd:string, or when values like `disable/0/false` are
/// not normalized to a valid boolean literal.
///
/// `current_value` is the value the CPE last reported for this parameter. Some
/// firmwares (mostly ZTE/Huawei) only accept `1`/`0` for booleans even though
/// both forms are valid xsd:boolean, so keep the same lexical style the CPE
/// itself uses to avoid regressions on those devices.
fn normalize_param_value_for_type(
    value: &str,
    xsd_type: &str,
    current_value: Option<&str>,
) -> String {
    let ty = xsd_type.trim().to_ascii_lowercase();
    if ty.contains("boolean") {
        let normalized = match value.trim().to_ascii_lowercase().as_str() {
            "1" | "true" | "yes" | "on" | "enable" | "enabled" | "aktif" => Some(true),
            "0" | "false" | "no" | "off" | "disable" | "disabled" | "nonaktif" | "mati" => {
                Some(false)
            }
            _ => None,
        };
        if let Some(flag) = normalized {
            let numeric_style = matches!(current_value.map(str::trim), Some("1") | Some("0"));
            return if numeric_style {
                if flag { "1" } else { "0" }.to_string()
            } else if flag {
                "true".to_string()
            } else {
                "false".to_string()
            };
        }
    } else if ty.contains("int") || ty.contains("unsigned") || ty.contains("long") {
        return value.trim().to_string();
    }
    value.to_string()
}

async fn set_device_params(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<SetParamsReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let stored_types = st.db.get_device_param_types(&id).unwrap_or_default();
    let stored_values = st.db.get_device_params_map(&id).unwrap_or_default();
    let items: Vec<serde_json::Value> = req
        .params
        .into_iter()
        .map(|p| {
            let param_type = p
                .param_type
                .filter(|t| !t.trim().is_empty())
                .or_else(|| stored_types.get(&p.name).cloned())
                .unwrap_or_else(|| "xsd:string".to_string());
            let value = normalize_param_value_for_type(
                &p.value,
                &param_type,
                stored_values.get(&p.name).map(String::as_str),
            );
            serde_json::json!({
                "name": p.name,
                "value": value,
                "type": param_type
            })
        })
        .collect();
    let tid = match st.db.enqueue_task(
        &id,
        "set_params",
        &serde_json::json!({ "params": items }),
    ) {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };

    let summon_msg = if req.summon.unwrap_or(true) {
        cwmp::summon_device(
            &dev.connection_request_url,
            &dev.connection_request_user,
            &dev.connection_request_pass,
        )
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e))
    } else {
        "Queued".to_string()
    };

    (
        StatusCode::OK,
        Json(serde_json::json!({ "ok": true, "task_id": tid, "summon": summon_msg })),
    )
}

async fn quick_update_wifi(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<QuickWifiReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let idx = req.wlan_index.unwrap_or(1);
    let base = format!("InternetGatewayDevice.LANDevice.1.WLANConfiguration.{}", idx);
    let mut updates = Vec::new();
    if let Some(en) = req.enable {
        updates.push(serde_json::json!({
            "name": format!("{}.Enable", base),
            "value": if en { "true" } else { "false" },
            "type": "xsd:boolean"
        }));
    }
    if let Some(ssid) = req.ssid {
        if !ssid.trim().is_empty() {
            updates.push(serde_json::json!({
                "name": format!("{}.SSID", base),
                "value": ssid.trim(),
                "type": "xsd:string"
            }));
        }
    }
    if let Some(sec) = req.security_mode {
        let s = sec.trim();
        if !s.is_empty() {
            let beacon = if s.eq_ignore_ascii_case("None") { "None" } else { s };
            updates.push(serde_json::json!({
                "name": format!("{}.BeaconType", base),
                "value": beacon,
                "type": "xsd:string"
            }));
        }
    }
    if let Some(pass) = req.password {
        if pass.len() >= 8 {
            let existing = st.db.get_device_params_map(&id).unwrap_or_default();
            let candidates = [
                format!("{}.PreSharedKey.1.KeyPassphrase", base),
                format!("{}.KeyPassphrase", base),
                format!("{}.PreSharedKey.1.PreSharedKey", base),
            ];
            let mut matched: Vec<String> = candidates
                .iter()
                .filter(|p| existing.contains_key(*p))
                .cloned()
                .collect();
            if matched.is_empty() {
                matched.push(candidates[0].clone());
            }
            for path in matched {
                updates.push(serde_json::json!({ "name": path, "value": pass, "type": "xsd:string" }));
            }
        }
    }
    if updates.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Isi SSID, Security Mode, atau Password (min 8 karakter)" })),
        );
    }
    let tid = match st
        .db
        .enqueue_task(&id, "set_params", &serde_json::json!({ "params": updates }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon_msg = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    .unwrap_or_else(|e| format!("Queued ({})", e));
    (
        StatusCode::OK,
        Json(serde_json::json!({ "ok": true, "task_id": tid, "summon": summon_msg })),
    )
}

async fn factory_reset_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })));
    };
    let tid = match st.db.enqueue_task(&id, "factory_reset", &serde_json::json!({})) {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon = cwmp::summon_device(&dev.connection_request_url, &dev.connection_request_user, &dev.connection_request_pass)
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e));
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "task_id": tid, "summon": summon })))
}

async fn delete_device_object(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<DeleteObjReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })));
    };
    let mut obj = req.object_name.trim().to_string();
    if !obj.ends_with('.') {
        obj.push('.');
    }
    let tid = match st
        .db
        .enqueue_task(&id, "delete_object", &serde_json::json!({ "object_name": obj }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon = cwmp::summon_device(&dev.connection_request_url, &dev.connection_request_user, &dev.connection_request_pass)
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e));
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "task_id": tid, "summon": summon })))
}

fn resolve_cwmp_public_base(
    st: &ApiState,
    request_base: Option<&str>,
    headers: &HeaderMap,
) -> String {
    if let Some(base) = request_base.map(str::trim).filter(|s| !s.is_empty()) {
        return base.trim_end_matches('/').to_string();
    }
    if let Ok(base) = std::env::var("ACS_PUBLIC_URL") {
        let trimmed = base.trim().trim_end_matches('/').to_string();
        if !trimmed.is_empty() {
            return trimmed;
        }
    }
    if let Some(base) = st
        .db
        .get_all_settings()
        .ok()
        .and_then(|s| s.get("acs_public_url").cloned())
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
    {
        return base;
    }
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').next().unwrap_or("http").trim())
        .filter(|v| *v == "http" || *v == "https")
        .unwrap_or("http");
    let forwarded = headers
        .get("x-forwarded-host")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty());
    let host_header = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("127.0.0.1")
        .trim();
    let host = if let Some(fh) = forwarded {
        fh
    } else if host_header.starts_with('[') {
        host_header
            .find(']')
            .map(|i| host_header[..=i].to_string())
            .unwrap_or_else(|| host_header.to_string())
    } else {
        host_header
            .split(':')
            .next()
            .unwrap_or("127.0.0.1")
            .to_string()
    };
    let cwmp_port: u16 = std::env::var("CWMP_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(7547);
    let has_port = if host.starts_with('[') {
        host.contains("]:")
    } else {
        host.contains(':')
    };
    if has_port {
        format!("{}://{}", proto, host)
    } else {
        format!("{}://{}:{}", proto, host, cwmp_port)
    }
}

async fn push_firmware_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(req): Json<PushFirmwareReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })));
    };
    let mut url = req.url.trim().to_string();
    let mut file_type = req.file_type;
    let mut size = req.size;
    let mut base_url: Option<String> = None;
    let file_id = req
        .file_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    if let Some(ref fid) = file_id {
        let Some(rec) = st.db.get_acs_file(fid).ok().flatten() else {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "ok": false, "error": "File firmware tidak ditemukan" })),
            );
        };
        if !cwmp::files::file_path(fid).is_file() {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "ok": false, "error": "File firmware tidak ada di storage" })),
            );
        }
        let base = resolve_cwmp_public_base(&st, req.acs_url.as_deref(), &headers);
        let token = cwmp::files::make_file_token(&st.db, fid);
        url = format!("{}/acs-files/{}", base.trim_end_matches('/'), token);
        base_url = Some(base);
        if file_type.is_none() {
            file_type = Some(rec.file_type.clone());
        }
        if size.is_none() {
            size = Some(rec.size.max(0) as u64);
        }
    }
    if url.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "URL firmware atau file_id wajib diisi"
            })),
        );
    }
    let payload = serde_json::json!({
        "file_type": file_type.unwrap_or_else(|| "1 Firmware Upgrade Image".to_string()),
        "url": url,
        "size": size.unwrap_or(0),
        "file_id": file_id,
        "base_url": base_url,
        "url_expires_in": if file_id.is_some() { Some(cwmp::files::file_token_ttl_secs()) } else { None }
    });
    let tid = match st.db.enqueue_task(&id, "download", &payload) {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon = cwmp::summon_device(&dev.connection_request_url, &dev.connection_request_user, &dev.connection_request_pass)
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e));
    (
        StatusCode::OK,
        Json(serde_json::json!({ "ok": true, "task_id": tid, "url": url, "summon": summon })),
    )
}

async fn full_scan_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })));
    };
    let root = if dev.data_model == "TR-181" { "Device." } else { "InternetGatewayDevice." };
    let tid = match st
        .db
        .enqueue_task(&id, "get_params", &serde_json::json!({ "paths": [root] }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let summon = cwmp::summon_device(&dev.connection_request_url, &dev.connection_request_user, &dev.connection_request_pass)
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e));
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "task_id": tid, "root": root, "summon": summon })))
}

async fn ping_diag_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<PingDiagReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })));
    };
    let host = req.host.trim();
    if host.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": "Host tujuan ping wajib diisi" })));
    }
    let count = req.count.unwrap_or(4).clamp(1, 100);
    let prefix = if dev.data_model == "TR-181" { "Device.IP.Diagnostics.IPPing" } else { "InternetGatewayDevice.IPPingDiagnostics" };
    let updates = vec![
        serde_json::json!({ "name": format!("{}.Host", prefix), "value": host, "type": "xsd:string" }),
        serde_json::json!({ "name": format!("{}.NumberOfRepetitions", prefix), "value": count.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.Timeout", prefix), "value": "2000", "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.DiagnosticsState", prefix), "value": "Requested", "type": "xsd:string" }),
    ];
    let tid = match st
        .db
        .enqueue_task(&id, "set_params", &serde_json::json!({ "params": updates }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let _ = st
        .db
        .enqueue_task(&id, "get_params", &serde_json::json!({ "paths": [format!("{}.", prefix)] }));
    let summon = cwmp::summon_device(&dev.connection_request_url, &dev.connection_request_user, &dev.connection_request_pass)
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e));
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "task_id": tid, "host": host, "summon": summon })))
}

async fn traceroute_diag_device(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<TraceRouteReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let host = req.host.trim();
    if host.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Host tujuan traceroute wajib diisi" })),
        );
    }
    let max_hops = req.max_hops.unwrap_or(30).clamp(1, 64);
    let tries = req.tries.unwrap_or(3).clamp(1, 10);
    let timeout_ms = req.timeout_ms.unwrap_or(5000).clamp(500, 60_000);
    let prefix = if dev.data_model == "TR-181" {
        "Device.IP.Diagnostics.TraceRoute"
    } else {
        "InternetGatewayDevice.TraceRouteDiagnostics"
    };
    let updates = vec![
        serde_json::json!({ "name": format!("{}.Host", prefix), "value": host, "type": "xsd:string" }),
        serde_json::json!({ "name": format!("{}.NumberOfTries", prefix), "value": tries.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.MaxHopCount", prefix), "value": max_hops.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.Timeout", prefix), "value": timeout_ms.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.DiagnosticsState", prefix), "value": "Requested", "type": "xsd:string" }),
    ];
    let tid = match st
        .db
        .enqueue_task(&id, "set_params", &serde_json::json!({ "params": updates }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };
    let _ = st.db.enqueue_task(
        &id,
        "get_params",
        &serde_json::json!({ "paths": [format!("{}.", prefix)] }),
    );
    let summon = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    .unwrap_or_else(|e| format!("Queued ({})", e));
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "host": host,
            "max_hops": max_hops,
            "tries": tries,
            "timeout_ms": timeout_ms,
            "prefix": prefix,
            "summon": summon
        })),
    )
}

async fn add_device_tag(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<TagReq>,
) -> impl IntoResponse {
    let tag = req.tag.trim().to_string();
    if tag.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": "Tag kosong" })));
    }
    if let Ok(Some(mut dev)) = st.db.get_device(&id) {
        if !dev.tags.contains(&tag) {
            dev.tags.push(tag);
            let _ = st.db.update_device_tags(&id, &dev.tags);
        }
        return (StatusCode::OK, Json(serde_json::json!({ "ok": true, "tags": dev.tags })));
    }
    (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })))
}

async fn remove_device_tag(
    State(st): State<ApiState>,
    Path((id, tag)): Path<(String, String)>,
) -> impl IntoResponse {
    if let Ok(Some(mut dev)) = st.db.get_device(&id) {
        dev.tags.retain(|t| t != &tag);
        let _ = st.db.update_device_tags(&id, &dev.tags);
        return (StatusCode::OK, Json(serde_json::json!({ "ok": true, "tags": dev.tags })));
    }
    (StatusCode::NOT_FOUND, Json(serde_json::json!({ "ok": false, "error": "Device not found" })))
}

#[derive(Deserialize)]
struct SetDeviceAttributesReq {
    attributes: AttributePayloadInput,
    #[serde(default)]
    summon: Option<bool>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum AttributePayloadInput {
    List(Vec<AttributePayloadItem>),
    Map(HashMap<String, AttributePayloadItem>),
}

#[derive(Deserialize, Default)]
struct AttributePayloadItem {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    notification: Option<i32>,
    #[serde(default, alias = "notificationChange")]
    notification_change: Option<bool>,
    #[serde(default, alias = "accessList")]
    access_list: Option<Vec<String>>,
}

async fn get_device_attributes(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if st.db.get_device(&id).ok().flatten().is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    }
    let settings = st.db.get_all_settings().unwrap_or_default();
    let attributes = settings
        .get(&format!("param_attributes::{}", id))
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    let rpc_methods = settings
        .get(&format!("rpc_methods::{}", id))
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .unwrap_or_else(|| serde_json::json!([]));
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "attributes": attributes,
            "rpc_methods": rpc_methods
        })),
    )
}

async fn set_device_attributes(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<SetDeviceAttributesReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let mut updates: Vec<serde_json::Value> = Vec::new();
    let mut push_update = |name: String, item: AttributePayloadItem| {
        let name = name.trim().to_string();
        if name.is_empty() {
            return;
        }
        updates.push(serde_json::json!({
            "name": name,
            "notification": item.notification.unwrap_or(0),
            "notification_change": item.notification_change.unwrap_or(false),
            "access_list": item.access_list.unwrap_or_default()
        }));
    };
    match req.attributes {
        AttributePayloadInput::List(items) => {
            for item in items {
                let Some(name) = item.name.clone() else {
                    continue;
                };
                push_update(name, item);
            }
        }
        AttributePayloadInput::Map(map) => {
            for (name, item) in map {
                push_update(name, item);
            }
        }
    }
    if updates.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Minimal satu parameter attribute harus diisi"
            })),
        );
    }
    let tid = match st.db.enqueue_task(
        &id,
        "set_attributes",
        &serde_json::json!({ "attributes": updates }),
    ) {
        Ok(tid) => tid,
        Err(e) => {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            );
        }
    };
    let summon_msg = if req.summon.unwrap_or(true) {
        cwmp::summon_device(
            &dev.connection_request_url,
            &dev.connection_request_user,
            &dev.connection_request_pass,
        )
        .await
        .unwrap_or_else(|e| format!("Queued ({})", e))
    } else {
        "Queued".to_string()
    };
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "summon": summon_msg
        })),
    )
}

async fn list_tasks(
    State(st): State<ApiState>,
    Query(q): Query<PaginationQuery>,
) -> impl IntoResponse {
    let db = st.db.clone();
    let result = run_blocking(move || -> anyhow::Result<serde_json::Value> {
        let page = db.list_tasks_page(
            q.device_id.as_deref(),
            q.status.as_deref(),
            q.page,
            q.limit,
        )?;
        let mut counts = db.task_status_counts()?;
        let all_count: i64 = counts.values().sum();
        counts.insert("all".to_string(), all_count);
        let mut value = serde_json::to_value(page)?;
        if let Some(obj) = value.as_object_mut() {
            obj.insert("counts".to_string(), serde_json::to_value(counts)?);
        }
        Ok(value)
    })
    .await;
    match result {
        Ok(page) => (StatusCode::OK, Json(page)),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn cancel_task_api(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let db = st.db.clone();
    match run_blocking(move || db.cancel_task(&id)).await {
        Ok(true) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "status": "cancelled" })),
        ),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({
                "ok": false,
                "error": "Task tidak ditemukan atau sudah selesai"
            })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn clear_pending_tasks_api(
    State(st): State<ApiState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if st.db.get_device(&id).ok().flatten().is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    }
    let db = st.db.clone();
    let device_id = id.clone();
    match run_blocking(move || db.cancel_pending_tasks(&device_id)).await {
        Ok(cancelled) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "cancelled": cancelled })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn list_faults(
    State(st): State<ApiState>,
    Query(q): Query<PaginationQuery>,
) -> impl IntoResponse {
    let db = st.db.clone();
    match run_blocking(move || {
        db.list_faults_page(q.device_id.as_deref(), q.code.as_deref(), q.page, q.limit)
    })
    .await
    {
        Ok(page) => (StatusCode::OK, Json(serde_json::to_value(page).unwrap())),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn clear_faults(State(st): State<ApiState>) -> impl IntoResponse {
    match st.db.clear_faults() {
        Ok(deleted) => (StatusCode::OK, Json(serde_json::json!({ "ok": true, "deleted": deleted }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

async fn get_settings(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.db.get_all_settings().unwrap_or_default())
}

async fn save_settings(
    State(st): State<ApiState>,
    Json(items): Json<HashMap<String, String>>,
) -> impl IntoResponse {
    let enabled = |key: &str| items.get(key).map(|v| v.as_str() == "true").unwrap_or(false);
    for (enable_key, user_key, pass_key, label) in [
        ("nbi_auth_enabled", "nbi_auth_user", "nbi_auth_pass", "NBI"),
        ("cwmp_auth_enabled", "cwmp_auth_user", "cwmp_auth_pass", "CWMP"),
    ] {
        if enabled(enable_key) {
            let u = items.get(user_key).map(|v| v.trim()).unwrap_or("");
            let p = items.get(pass_key).map(|v| v.trim()).unwrap_or("");
            if u.is_empty() || p.is_empty() {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({
                        "ok": false,
                        "error": format!("Autentikasi {label} aktif: username dan password wajib diisi.")
                    })),
                );
            }
        }
    }

    let previous = st.db.get_all_settings().unwrap_or_default();
    match st.db.save_settings(&items) {
        Ok(_) => {
            if let Ok(all) = st.db.get_all_settings() {
                let cu = all.get("cr_username").filter(|v| !v.trim().is_empty()).map(|v| v.as_str()).unwrap_or("acs");
                let cp = all.get("cr_password").filter(|v| !v.trim().is_empty()).map(|v| v.as_str()).unwrap_or("acs123");
                cwmp::set_global_cr_creds(cu, cp);

                let old_user = previous.get("admin_user").map(|v| v.as_str()).unwrap_or("admin");
                let old_pass = previous.get("admin_pass").map(|v| v.as_str()).unwrap_or("admin123");
                let new_user = all.get("admin_user").map(|v| v.as_str()).unwrap_or("admin");
                let new_pass = all.get("admin_pass").map(|v| v.as_str()).unwrap_or("admin123");
                if old_user != new_user || old_pass != new_pass {
                    // Password/username admin berubah: semua sesi lama langsung tidak berlaku.
                    st.auth_tokens.lock().unwrap().clear();
                }
            }
            (StatusCode::OK, Json(serde_json::json!({ "ok": true })))
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

#[derive(Deserialize)]
struct DeviceCrCredsReq {
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    push_to_modem: bool,
}

async fn save_device_cr_creds(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<DeviceCrCredsReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device not found" })),
        );
    };
    let u = req.username.trim();
    let p = req.password.trim();
    if let Err(e) = st.db.update_device_cr_creds(&id, u, p) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        );
    }
    if req.push_to_modem {
        let prefix = if dev.data_model == "TR-181" {
            "Device.ManagementServer"
        } else {
            "InternetGatewayDevice.ManagementServer"
        };
        let _ = st.db.enqueue_task(
            &id,
            "set_params",
            &serde_json::json!({
                "cr_sync": true,
                "params": [
                    { "name": format!("{}.ConnectionRequestUsername", prefix), "value": u, "type": "xsd:string" },
                    { "name": format!("{}.ConnectionRequestPassword", prefix), "value": p, "type": "xsd:string" }
                ]
            }),
        );
    }
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "message": if req.push_to_modem {
                "Kredensial Connection Request disimpan & diantrekan ke modem"
            } else {
                "Kredensial Connection Request perangkat berhasil disimpan untuk Summon"
            }
        })),
    )
}

async fn import_genieacs(
    State(st): State<ApiState>,
    Json(req): Json<ImportGenieReq>,
) -> impl IntoResponse {
    match importer::import_from_genieacs_nbi(&req.nbi_url, &st.db, &st.vendor).await {
        Ok(count) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "imported": count })),
        ),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "ok": false, "error": e })),
        ),
    }
}

async fn add_wan_config(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<AddWanReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device tidak ditemukan" })),
        );
    };
    let all_params = st.db.get_device_params_map(&id).unwrap_or_default();
    let wcd = req.wan_conn_dev.unwrap_or(1);
    let slot = req.slot_index.unwrap_or(1);
    let slot_type = if req.slot_type == "WANIPConnection" {
        "WANIPConnection"
    } else {
        "WANPPPConnection"
    };
    let create_new = req.create_new_object.unwrap_or(true);
    let wcd_prefix = format!("InternetGatewayDevice.WANDevice.1.WANConnectionDevice.{}.", wcd);
    let wcd_exists = all_params.keys().any(|k| k.starts_with(&wcd_prefix));

    let wcd_token = if create_new && !wcd_exists {
        "{WCD}".to_string()
    } else {
        wcd.to_string()
    };
    let slot_token = if create_new {
        "{SLOT}".to_string()
    } else {
        slot.to_string()
    };
    let wcd_base = format!("InternetGatewayDevice.WANDevice.1.WANConnectionDevice.{}", wcd_token);
    let base = format!("{}.{}.{}", wcd_base, slot_type, slot_token);

    let prof_id = dev.vendor_profile.as_str();
    let mut updates = Vec::new();
    let mut push_s = |name: String, val: &str, t: &str| {
        updates.push(serde_json::json!({ "name": name, "value": val, "type": t }));
    };

    // Auto-normalize ConnectionType so Bridge never sends an invalid type for WANIPConnection vs WANPPPConnection
    let raw_mode = req.conn_mode.trim();
    let conn_mode = if raw_mode.contains("Bridged") {
        if slot_type == "WANIPConnection" {
            "IP_Bridged"
        } else {
            "PPPoE_Bridged"
        }
    } else {
        raw_mode
    };
    let is_routed = conn_mode.contains("Routed");

    // Auto-detect actual vendor parameter names from device_parameters first (works on ZTE F460/F609 CT-COM, F670L, Huawei, FiberHome, CIOT!)
    let detect_leaf = |candidates: &[&str], fallback: &str| -> String {
        for cand in candidates {
            let suffix = format!(".{}", cand);
            if all_params.keys().any(|k| k.contains("WANConnectionDevice.") && k.ends_with(&suffix)) {
                return (*cand).to_string();
            }
        }
        fallback.to_string()
    };

    let svc_fallback = match prof_id {
        "huawei" => "X_HW_SERVICELIST",
        "zte" => "X_ZTE-COM_ServiceList",
        "fiberhome" => "X_FH_ServiceList",
        "ciot_xpon" => "X_CMCC_ServiceList",
        _ => "X_CT-COM_ServiceList",
    };
    let svc_param = detect_leaf(
        &[
            "X_CT-COM_ServiceList",
            "X_ZTE-COM_ServiceList",
            "X_HW_SERVICELIST",
            "X_FH_ServiceList",
            "X_CMCC_ServiceList",
        ],
        svc_fallback,
    );

    let bind_fallback = match prof_id {
        "huawei" => "X_HW_LanInterface",
        "zte" => "X_ZTE-COM_LanInterface",
        "fiberhome" => "X_FH_LanInterface",
        "ciot_xpon" => "X_CMCC_LanInterface",
        _ => "X_CT-COM_LanInterface",
    };
    let bind_param = detect_leaf(
        &[
            "X_CT-COM_LanInterface",
            "X_ZTE-COM_LanInterface",
            "X_HW_LanInterface",
            "X_FH_LanInterface",
            "X_CMCC_LanInterface",
        ],
        bind_fallback,
    );

    // Check if VLAN is configured at WANConnectionDevice.{wcd}.X_CT-COM_WANEponLinkConfig / WANGponLinkConfig (ZTE F460/F609 CT-COM!)
    let ct_link_cfg = if all_params.keys().any(|k| k.contains(".X_CT-COM_WANEponLinkConfig.VLANIDMark")) {
        Some("X_CT-COM_WANEponLinkConfig")
    } else if all_params.keys().any(|k| k.contains(".X_CT-COM_WANGponLinkConfig.VLANIDMark")) {
        Some("X_CT-COM_WANGponLinkConfig")
    } else {
        None
    };

    if let Some(ref vlan) = req.vlan_id {
        let v = vlan.trim();
        let has_vlan = !v.is_empty() && v != "0";
        if let Some(link_obj) = ct_link_cfg {
            push_s(format!("{}.{}.Enable", wcd_base, link_obj), "true", "xsd:boolean");
            if has_vlan {
                push_s(format!("{}.{}.Mode", wcd_base, link_obj), "2", "xsd:unsignedInt");
                push_s(format!("{}.{}.VLANIDMark", wcd_base, link_obj), v, "xsd:unsignedInt");
            } else {
                push_s(format!("{}.{}.Mode", wcd_base, link_obj), "0", "xsd:unsignedInt");
                push_s(format!("{}.{}.VLANIDMark", wcd_base, link_obj), "0", "xsd:unsignedInt");
            }
        } else if has_vlan {
            let vlan_param = detect_leaf(
                &["X_HW_VLAN", "X_ZTE-COM_VLANID", "X_ZTE-COM_VlanID", "X_FH_VLAN", "X_CMCC_VLANIDMark", "VLANID"],
                match prof_id {
                    "huawei" => "X_HW_VLAN",
                    "zte" => "X_ZTE-COM_VLANID",
                    "fiberhome" => "X_FH_VLAN",
                    "ciot_xpon" => "X_CMCC_VLANIDMark",
                    _ => "VLANID",
                },
            );
            if vlan_param == "X_CMCC_VLANIDMark" {
                push_s(format!("{}.X_CMCC_VLANMode", base), "1", "xsd:unsignedInt");
            }
            push_s(format!("{}.{}", base, vlan_param), v, "xsd:unsignedInt");
        }
    } else if let Some(link_obj) = ct_link_cfg {
        // Ensure EPON/GPON link config is enabled even for untagged Bridge WAN on ZTE CT-COM
        push_s(format!("{}.{}.Enable", wcd_base, link_obj), "true", "xsd:boolean");
        push_s(format!("{}.{}.Mode", wcd_base, link_obj), "0", "xsd:unsignedInt");
    }

    push_s(format!("{}.Enable", base), "true", "xsd:boolean");
    push_s(format!("{}.ConnectionType", base), conn_mode, "xsd:string");

    if is_routed {
        push_s(format!("{}.NATEnabled", base), "true", "xsd:boolean");
    }

    if !req.service_list.trim().is_empty() {
        push_s(format!("{}.{}", base, svc_param), req.service_list.trim(), "xsd:string");
    }

    // PPPoE credentials when WANPPPConnection + Routed
    if slot_type == "WANPPPConnection" && is_routed {
        if let Some(ref u) = req.pppoe_user {
            if !u.trim().is_empty() {
                push_s(format!("{}.Username", base), u.trim(), "xsd:string");
            }
        }
        if let Some(ref p) = req.pppoe_pass {
            if !p.is_empty() {
                push_s(format!("{}.Password", base), p, "xsd:string");
            }
        }
    }

    // Port Binding (LAN 1..4 / SSID 1..8, plus WAN interface itself for ZTE F670L)
    if let Some(ref binds) = req.bind_interfaces {
        let mut b_str = binds.trim().to_string();
        if !b_str.is_empty() {
            if req.is_f670l.unwrap_or(false) && !b_str.contains(&base) {
                b_str = format!("{},{}", base, b_str);
            }
            push_s(format!("{}.{}", base, bind_param), &b_str, "xsd:string");
        }
    }

    // Optional DHCP Service Enable/Disable on bound LAN/SSID (auto-detected per vendor to avoid 9005)
    if let Some(dhcp_en) = req.dhcp_enable {
        let dhcp_candidates = [
            "X_CT-COM_LanInterface-DHCPEnable",
            "X_ZTE-COM_LanInterface-DHCPEnable",
            "X_CMCC_LanInterface-DHCPEnable",
            "X_HW_DHCPEnable",
            "X_FH_DHCPEnable",
        ];
        if let Some(dhcp_leaf) = dhcp_candidates.iter().find(|cand| {
            let suffix = format!(".{}", cand);
            all_params.keys().any(|k| k.contains("WANConnectionDevice.") && k.ends_with(&suffix))
        }) {
            push_s(
                format!("{}.{}", base, dhcp_leaf),
                if dhcp_en { "true" } else { "false" },
                "xsd:boolean",
            );
        }
    }

    let tid = if create_new {
        if !wcd_exists {
            // Step 1: Create WANConnectionDevice.{WCD}, then auto-chain child WANIP/PPPConnection.{SLOT}, then SetParameterValues!
            match st.db.enqueue_task(
                &id,
                "add_object",
                &serde_json::json!({
                    "object_name": "InternetGatewayDevice.WANDevice.1.WANConnectionDevice.",
                    "next_add_child": slot_type,
                    "next_set_params": updates
                }),
            ) {
                Ok(t) => t,
                Err(e) => return queue_full_response(e),
            }
        } else {
            // WANConnectionDevice.{wcd} exists: create child slot, then auto-chain SetParameterValues!
            let obj_parent = format!("{}.{}.", wcd_base, slot_type);
            match st.db.enqueue_task(
                &id,
                "add_object",
                &serde_json::json!({
                    "object_name": obj_parent,
                    "next_set_params": updates
                }),
            ) {
                Ok(t) => t,
                Err(e) => return queue_full_response(e),
            }
        }
    } else {
        let t = match st
            .db
            .enqueue_task(&id, "set_params", &serde_json::json!({ "params": updates }))
        {
            Ok(t) => t,
            Err(e) => return queue_full_response(e),
        };
        let _ = st.db.enqueue_task(
            &id,
            "get_params",
            &serde_json::json!({ "paths": ["InternetGatewayDevice.WANDevice.1."] }),
        );
        t
    };

    let summon_msg = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    .unwrap_or_else(|e| format!("Queued ({})", e));

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "target_path": base,
            "params_count": updates.len(),
            "summon": summon_msg
        })),
    )
}

fn validate_port_mapping_input(req: &AddPortMappingReq) -> Result<(), &'static str> {
    if req.internal_client.trim().is_empty() {
        return Err("IP tujuan internal wajib diisi");
    }
    if req.external_port == 0
        || req.external_port > 65535
        || req.internal_port == 0
        || req.internal_port > 65535
    {
        return Err("Port harus di rentang 1–65535");
    }
    Ok(())
}

fn build_port_mapping_updates(
    all_params: &HashMap<String, String>,
    param_prefix: &str,
    req: &AddPortMappingReq,
) -> Vec<serde_json::Value> {
    let protocol = match req.protocol.trim().to_ascii_uppercase().as_str() {
        "UDP" => "UDP",
        "TCP/UDP" | "BOTH" => "TCP/UDP",
        _ => "TCP",
    };
    let description = if req.description.trim().is_empty() {
        format!("Port-{}-{}", req.external_port, protocol)
    } else {
        req.description.trim().to_string()
    };
    let enabled = req.enabled.unwrap_or(true);
    let client_ip = req.internal_client.trim();

    let has_zte_name = all_params
        .keys()
        .any(|k| k.contains(".PortMapping.") && k.ends_with(".X_ZTE-COM_Name"));
    let has_ext_end = all_params
        .keys()
        .any(|k| k.contains(".PortMapping.") && k.ends_with(".ExternalPortEndRange"));
    let has_zte_int_end = all_params
        .keys()
        .any(|k| k.contains(".PortMapping.") && k.ends_with(".X_ZTE-COM_InternalPortEndRange"));
    let has_zte_remote_end = all_params
        .keys()
        .any(|k| k.contains(".PortMapping.") && k.ends_with(".X_ZTE-COM_RemoteHostEndRange"));

    let mut updates = vec![
        serde_json::json!({ "name": format!("{}.PortMappingEnabled", param_prefix), "value": if enabled { "true" } else { "false" }, "type": "xsd:boolean" }),
        serde_json::json!({ "name": format!("{}.PortMappingProtocol", param_prefix), "value": protocol, "type": "xsd:string" }),
        serde_json::json!({ "name": format!("{}.ExternalPort", param_prefix), "value": req.external_port.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.InternalPort", param_prefix), "value": req.internal_port.to_string(), "type": "xsd:unsignedInt" }),
        serde_json::json!({ "name": format!("{}.InternalClient", param_prefix), "value": client_ip, "type": "xsd:string" }),
        serde_json::json!({ "name": format!("{}.PortMappingDescription", param_prefix), "value": description, "type": "xsd:string" }),
    ];
    let remote_host = if req.remote_host.trim().is_empty() {
        if has_zte_name { "0.0.0.0" } else { "" }
    } else {
        req.remote_host.trim()
    };
    if !remote_host.is_empty() {
        updates.push(serde_json::json!({
            "name": format!("{}.RemoteHost", param_prefix),
            "value": remote_host,
            "type": "xsd:string"
        }));
    }
    if has_zte_remote_end {
        updates.push(serde_json::json!({
            "name": format!("{}.X_ZTE-COM_RemoteHostEndRange", param_prefix),
            "value": if remote_host.is_empty() { "0.0.0.0" } else { remote_host },
            "type": "xsd:string"
        }));
    }
    let ext_end = req.external_port_end.unwrap_or(req.external_port);
    if (has_ext_end || ext_end > req.external_port) && ext_end >= req.external_port && ext_end <= 65535 {
        updates.push(serde_json::json!({
            "name": format!("{}.ExternalPortEndRange", param_prefix),
            "value": ext_end.to_string(),
            "type": "xsd:unsignedInt"
        }));
    }
    let int_end = req.internal_port_end.unwrap_or(req.internal_port);
    if has_zte_int_end && int_end >= req.internal_port && int_end <= 65535 {
        updates.push(serde_json::json!({
            "name": format!("{}.X_ZTE-COM_InternalPortEndRange", param_prefix),
            "value": int_end.to_string(),
            "type": "xsd:unsignedInt"
        }));
    }
    if has_zte_name {
        updates.push(serde_json::json!({
            "name": format!("{}.X_ZTE-COM_Name", param_prefix),
            "value": description,
            "type": "xsd:string"
        }));
    }
    updates
}

async fn add_port_mapping(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<AddPortMappingReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device tidak ditemukan" })),
        );
    };
    if let Err(msg) = validate_port_mapping_input(&req) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": msg })),
        );
    }

    let base = req.wan_base.trim().trim_end_matches('.').to_string();
    let valid_base = base.starts_with("InternetGatewayDevice.WANDevice.")
        && (base.contains(".WANPPPConnection.") || base.contains(".WANIPConnection."))
        && base.matches('.').count() >= 5;
    if !valid_base {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Slot WAN tujuan tidak valid" })),
        );
    }

    let mapping_base = format!("{}.PortMapping.", base);
    // {SLOT} is replaced by the instance number returned by AddObjectResponse.
    let param_prefix = format!("{}.PortMapping.{{SLOT}}", base);
    let all_params = st.db.get_device_params_map(&id).unwrap_or_default();
    let updates = build_port_mapping_updates(&all_params, &param_prefix, &req);

    let refresh_path = {
        let parts: Vec<&str> = base.split('.').collect();
        if parts.len() >= 3 {
            format!("{}.{}.{}.", parts[0], parts[1], parts[2])
        } else {
            "InternetGatewayDevice.WANDevice.1.".to_string()
        }
    };

    let tid = match st
        .db
        .enqueue_task(
            &id,
            "add_object",
            &serde_json::json!({
                "object_name": mapping_base,
                "next_set_params": updates,
                "refresh_path": refresh_path
            }),
        )
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };

    let summon_msg = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    .unwrap_or_else(|e| format!("Queued ({})", e));

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "target_path": param_prefix,
            "params_count": updates.len(),
            "summon": summon_msg
        })),
    )
}

async fn update_port_mapping(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    Json(req): Json<AddPortMappingReq>,
) -> impl IntoResponse {
    let Some(dev) = st.db.get_device(&id).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Device tidak ditemukan" })),
        );
    };
    if let Err(msg) = validate_port_mapping_input(&req) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": msg })),
        );
    }

    let object_path = req
        .object_path
        .as_deref()
        .unwrap_or("")
        .trim()
        .trim_end_matches('.')
        .to_string();
    let parts: Vec<&str> = object_path.split('.').collect();
    let valid_path = object_path.starts_with("InternetGatewayDevice.WANDevice.")
        && object_path.contains(".PortMapping.")
        && parts.last().and_then(|v| v.parse::<u32>().ok()).unwrap_or(0) > 0;
    if !valid_path {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Path port mapping tidak valid" })),
        );
    }

    let all_params = st.db.get_device_params_map(&id).unwrap_or_default();
    let updates = build_port_mapping_updates(&all_params, &object_path, &req);
    let tid = match st
        .db
        .enqueue_task(&id, "set_params", &serde_json::json!({ "params": updates }))
    {
        Ok(tid) => tid,
        Err(e) => return queue_full_response(e),
    };

    let summon_msg = cwmp::summon_device(
        &dev.connection_request_url,
        &dev.connection_request_user,
        &dev.connection_request_pass,
    )
    .await
    .unwrap_or_else(|e| format!("Queued ({})", e));

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "task_id": tid,
            "target_path": object_path,
            "params_count": updates.len(),
            "summon": summon_msg
        })),
    )
}

async fn serve_admin_index() -> impl IntoResponse {
    serve_asset("index.html")
}

// --- Auth & Custom Logo ---

fn extract_auth_cookie(headers: &HeaderMap) -> Option<String> {
    let cookie = headers.get(header::COOKIE)?.to_str().ok()?;
    for p in cookie.split(';') {
        if let Some(v) = p.trim().strip_prefix("RUST_ACS_AUTH=") {
            return Some(v.to_string());
        }
    }
    None
}

async fn get_branding(State(st): State<ApiState>) -> impl IntoResponse {
    let s = st.db.get_all_settings().unwrap_or_default();
    Json(serde_json::json!({
        "brand_name": s.get("brand_name").cloned().unwrap_or_else(|| "Rust-ACS".into()),
        "brand_subtitle": s.get("brand_subtitle").cloned().unwrap_or_default(),
        "timezone": s.get("timezone").cloned().unwrap_or_default(),
    }))
}

fn current_actor(st: &ApiState, headers: &HeaderMap) -> Option<AuthSession> {
    let s = st.db.get_all_settings().unwrap_or_default();
    let enabled = s.get("auth_enabled").map(|v| v == "true").unwrap_or(false);
    if !enabled {
        return Some(AuthSession {
            username: "admin".to_string(),
            display_name: "Administrator".to_string(),
            role: "admin".to_string(),
        });
    }
    extract_auth_cookie(headers)
        .and_then(|tok| st.auth_tokens.lock().unwrap().get(&tok).cloned())
}

fn revoke_user_sessions(st: &ApiState, username: &str) {
    st.auth_tokens
        .lock()
        .unwrap()
        .retain(|_, session| session.username != username);
}

fn validate_username(raw: &str) -> Result<String, String> {
    let username = raw.trim();
    if username.is_empty() || username.len() > 32 {
        return Err("Username wajib diisi (maksimal 32 karakter)".to_string());
    }
    if !username
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err("Username hanya boleh berisi huruf, angka, titik, '-' atau '_'".to_string());
    }
    Ok(username.to_string())
}

fn validate_role(raw: &str) -> Result<String, String> {
    let role = raw.trim().to_lowercase();
    if !matches!(role.as_str(), "admin" | "operator" | "viewer") {
        return Err("Role tidak valid (admin, operator, viewer)".to_string());
    }
    Ok(role)
}

fn validate_password(raw: &str) -> Result<(), String> {
    let password = raw.trim();
    if password.len() < 4 {
        return Err("Password minimal 4 karakter".to_string());
    }
    if password.len() > 128 {
        return Err("Password maksimal 128 karakter".to_string());
    }
    Ok(())
}

fn normalize_display_name(raw: &str, fallback: &str) -> String {
    let name = raw.trim();
    if name.is_empty() {
        fallback.to_string()
    } else {
        name.chars().take(64).collect()
    }
}

async fn list_users(State(st): State<ApiState>) -> impl IntoResponse {
    match st.db.list_users() {
        Ok(users) => (StatusCode::OK, Json(serde_json::json!(users))),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn create_user(
    State(st): State<ApiState>,
    Json(req): Json<CreateUserReq>,
) -> impl IntoResponse {
    let username = match validate_username(&req.username) {
        Ok(v) => v,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": e }))),
    };
    let role = match validate_role(&req.role) {
        Ok(v) => v,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": e }))),
    };
    if let Err(e) = validate_password(&req.password) {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": e })));
    }
    if st.db.get_user_auth(&username).ok().flatten().is_some() {
        return (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "ok": false, "error": "Username sudah dipakai" })),
        );
    }
    let display_name = normalize_display_name(&req.display_name, &username);
    let enabled = req.enabled.unwrap_or(true);
    match st
        .db
        .create_user(&username, &display_name, req.password.trim(), &role, enabled)
    {
        Ok(_) => (StatusCode::OK, Json(serde_json::json!({ "ok": true, "username": username }))),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn update_user(
    State(st): State<ApiState>,
    Path(username): Path<String>,
    headers: HeaderMap,
    Json(req): Json<UpdateUserReq>,
) -> impl IntoResponse {
    let username = username.trim().to_string();
    let Some(existing) = st.db.get_user_auth(&username).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Akun tidak ditemukan" })),
        );
    };
    let role = match validate_role(&req.role) {
        Ok(v) => v,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": e }))),
    };
    let enabled = req.enabled.unwrap_or(existing.enabled);
    let display_name = normalize_display_name(
        req.display_name.as_deref().unwrap_or(&existing.display_name),
        &username,
    );
    let new_password = req
        .password
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(|p| p.to_string());
    if let Some(pass) = new_password.as_deref() {
        if let Err(e) = validate_password(pass) {
            return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": e })));
        }
    }

    let actor = current_actor(&st, &headers);
    let is_self = actor
        .as_ref()
        .map(|a| a.username == username)
        .unwrap_or(false);
    if is_self && (role != "admin" || !enabled) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Tidak dapat menonaktifkan atau menurunkan role akun sendiri"
            })),
        );
    }
    if existing.role == "admin" && existing.enabled && (role != "admin" || !enabled) {
        let others = st
            .db
            .count_other_enabled_admins(&username)
            .unwrap_or(0);
        if others == 0 {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "ok": false,
                    "error": "Minimal harus ada satu admin aktif"
                })),
            );
        }
    }

    let role_changed = existing.role != role;
    let enabled_changed = existing.enabled != enabled;
    let password_changed = new_password.is_some();
    let update = st
        .db
        .update_user(
            &username,
            &display_name,
            new_password.as_deref(),
            &role,
            enabled,
        )
        .unwrap_or(false);
    if !update {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Akun tidak ditemukan" })),
        );
    }
    if role_changed || enabled_changed || password_changed {
        revoke_user_sessions(&st, &username);
    } else {
        let mut tokens = st.auth_tokens.lock().unwrap();
        for session in tokens.values_mut() {
            if session.username == username {
                session.display_name = display_name.clone();
            }
        }
    }
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "username": username })))
}

async fn delete_user(
    State(st): State<ApiState>,
    Path(username): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let username = username.trim().to_string();
    let actor = current_actor(&st, &headers);
    if actor
        .as_ref()
        .map(|a| a.username == username)
        .unwrap_or(false)
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Tidak dapat menghapus akun sendiri" })),
        );
    }
    let Some(existing) = st.db.get_user_auth(&username).ok().flatten() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Akun tidak ditemukan" })),
        );
    };
    if existing.role == "admin" && existing.enabled {
        let others = st
            .db
            .count_other_enabled_admins(&username)
            .unwrap_or(0);
        if others == 0 {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "ok": false,
                    "error": "Minimal harus ada satu admin aktif"
                })),
            );
        }
    }
    match st.db.delete_user(&username) {
        Ok(true) => {
            revoke_user_sessions(&st, &username);
            (StatusCode::OK, Json(serde_json::json!({ "ok": true })))
        }
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "ok": false, "error": "Akun tidak ditemukan" })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn auth_me(State(st): State<ApiState>, headers: HeaderMap) -> impl IntoResponse {
    let s = st.db.get_all_settings().unwrap_or_default();
    let enabled = s.get("auth_enabled").map(|v| v == "true").unwrap_or(false);
    if !enabled {
        return Json(serde_json::json!({
            "authenticated": true,
            "auth_enabled": false,
            "user": "admin",
            "display_name": "Administrator",
            "role": "admin"
        }));
    }
    let session = extract_auth_cookie(&headers)
        .and_then(|tok| st.auth_tokens.lock().unwrap().get(&tok).cloned());
    match session {
        Some(session) => Json(serde_json::json!({
            "authenticated": true,
            "auth_enabled": true,
            "user": session.username,
            "display_name": session.display_name,
            "role": session.role
        })),
        None => Json(serde_json::json!({
            "authenticated": false,
            "auth_enabled": true,
            "user": "",
            "display_name": "",
            "role": ""
        })),
    }
}

async fn auth_login(
    State(st): State<ApiState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Json(req): Json<LoginReq>,
) -> impl IntoResponse {
    let username = req.username.trim().to_string();
    let attempt_key = format!("{}|{}", peer.ip(), username.to_lowercase());
    let now = Instant::now();

    {
        let mut limits = st.login_limits.lock().unwrap();
        let entry = limits.entry(attempt_key.clone()).or_insert(LoginAttempt {
            failures: 0,
            first_failure: now,
            locked_until: None,
        });
        if let Some(until) = entry.locked_until {
            if now < until {
                let secs = until.duration_since(now).as_secs().max(1);
                let minutes = (secs + 59) / 60;
                let mut h = HeaderMap::new();
                h.insert(header::RETRY_AFTER, secs.to_string().parse().unwrap());
                return (
                    StatusCode::TOO_MANY_REQUESTS,
                    h,
                    Json(serde_json::json!({
                        "ok": false,
                        "error": format!("Terlalu banyak percobaan login. Coba lagi dalam {} menit.", minutes)
                    })),
                );
            }
            entry.locked_until = None;
            entry.failures = 0;
            entry.first_failure = now;
        }
        if now.duration_since(entry.first_failure) > LOGIN_FAILURE_WINDOW {
            entry.failures = 0;
            entry.first_failure = now;
        }
    }

    let user = st.db.get_user_auth(&username).ok().flatten();
    let login_ok = user
        .as_ref()
        .map(|u| u.enabled && crate::util::verify_password(&req.password, &u.password))
        .unwrap_or(false);
    if login_ok {
        let user = user.expect("verified user exists");
        st.login_limits.lock().unwrap().remove(&attempt_key);
        let tok = uuid::Uuid::new_v4().to_string();
        let display_name = if user.display_name.trim().is_empty() {
            user.username.clone()
        } else {
            user.display_name.clone()
        };
        st.auth_tokens.lock().unwrap().insert(
            tok.clone(),
            AuthSession {
                username: user.username,
                display_name,
                role: user.role,
            },
        );
        let mut h = HeaderMap::new();
        h.insert(
            header::SET_COOKIE,
            format!("RUST_ACS_AUTH={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400", tok)
                .parse()
                .unwrap(),
        );
        (StatusCode::OK, h, Json(serde_json::json!({ "ok": true })))
    } else {
        let mut locked_now = false;
        {
            let mut limits = st.login_limits.lock().unwrap();
            let entry = limits.entry(attempt_key).or_insert(LoginAttempt {
                failures: 0,
                first_failure: now,
                locked_until: None,
            });
            if now.duration_since(entry.first_failure) > LOGIN_FAILURE_WINDOW {
                entry.failures = 0;
                entry.first_failure = now;
            }
            entry.failures += 1;
            if entry.failures >= LOGIN_MAX_FAILURES {
                entry.locked_until = Some(now + LOGIN_LOCKOUT_DURATION);
                locked_now = true;
            }
        }
        if locked_now {
            let mut h = HeaderMap::new();
            h.insert(
                header::RETRY_AFTER,
                LOGIN_LOCKOUT_DURATION.as_secs().to_string().parse().unwrap(),
            );
            (
                StatusCode::TOO_MANY_REQUESTS,
                h,
                Json(serde_json::json!({
                    "ok": false,
                    "error": "Terlalu banyak percobaan login yang gagal. Login dikunci sementara selama 15 menit."
                })),
            )
        } else {
            (
                StatusCode::UNAUTHORIZED,
                HeaderMap::new(),
                Json(serde_json::json!({ "ok": false, "error": "Username atau password salah" })),
            )
        }
    }
}

async fn auth_logout(State(st): State<ApiState>, headers: HeaderMap) -> impl IntoResponse {
    if let Some(tok) = extract_auth_cookie(&headers) {
        st.auth_tokens.lock().unwrap().remove(&tok);
    }
    let mut h = HeaderMap::new();
    h.insert(
        header::SET_COOKIE,
        "RUST_ACS_AUTH=; Path=/; HttpOnly; Max-Age=0".parse().unwrap(),
    );
    (StatusCode::OK, h, Json(serde_json::json!({ "ok": true })))
}

async fn upload_logo(_headers: HeaderMap, body: Bytes) -> impl IntoResponse {
    if body.is_empty() || body.len() > 2 * 1024 * 1024 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Ukuran logo maksimal 2MB" })),
        );
    }
    let bytes = body.as_ref();
    let ext = if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        "png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpg"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "webp"
    } else {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": "Format logo tidak didukung. Gunakan PNG, JPG, atau WebP (SVG tidak diizinkan)."
            })),
        );
    };
    for old in ["custom-logo.png", "custom-logo.jpg", "custom-logo.svg", "custom-logo.webp"] {
        let _ = std::fs::remove_file(old);
    }
    let fname = format!("custom-logo.{}", ext);
    match std::fs::write(&fname, &body) {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": true, "file": fname, "size": body.len() })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

async fn get_logo(headers: HeaderMap) -> impl IntoResponse {
    for (fname, mime) in [
        ("custom-logo.png", "image/png"),
        ("custom-logo.jpg", "image/jpeg"),
        ("custom-logo.webp", "image/webp"),
    ] {
        if let Ok(bytes) = tokio::fs::read(fname).await {
            let etag = format!("\"{:x}\"", md5::compute(&bytes));
            let not_modified = headers
                .get(header::IF_NONE_MATCH)
                .and_then(|value| value.to_str().ok())
                .map(|value| value.split(',').any(|part| part.trim() == etag))
                .unwrap_or(false);
            if not_modified {
                return (
                    StatusCode::NOT_MODIFIED,
                    [
                        (header::ETAG, etag),
                        (header::CACHE_CONTROL, "no-cache".to_string()),
                    ],
                )
                    .into_response();
            }
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, mime.to_string()),
                    (header::CACHE_CONTROL, "no-cache".to_string()),
                    (header::ETAG, etag),
                ],
                bytes,
            )
                .into_response();
        }
    }
    (
        StatusCode::NOT_FOUND,
        [(header::CACHE_CONTROL, "no-store".to_string())],
    )
        .into_response()
}

async fn delete_logo() -> impl IntoResponse {
    for old in ["custom-logo.png", "custom-logo.jpg", "custom-logo.svg", "custom-logo.webp"] {
        let _ = std::fs::remove_file(old);
    }
    Json(serde_json::json!({ "ok": true }))
}

// --- Admin UI CRUD for GenieACS Core Objects (Presets, Provisions, Virtual Parameters, Files) ---

async fn acs_list_presets(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.db.list_presets().unwrap_or_default())
}
async fn acs_save_preset(
    State(st): State<ApiState>,
    Json(p): Json<crate::db::PresetRecord>,
) -> impl IntoResponse {
    if p.id.trim().is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": "ID Preset wajib diisi" })));
    }
    match st.db.upsert_preset(&p) {
        Ok(_) => (StatusCode::OK, Json(serde_json::json!({ "ok": true }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}
async fn acs_delete_preset(State(st): State<ApiState>, Path(id): Path<String>) -> impl IntoResponse {
    let _ = st.db.delete_preset(&id);
    Json(serde_json::json!({ "ok": true }))
}

async fn acs_list_provisions(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.db.list_provisions().unwrap_or_default())
}
async fn acs_save_provision(
    State(st): State<ApiState>,
    Json(r): Json<crate::db::ScriptRecord>,
) -> impl IntoResponse {
    if r.id.trim().is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": "Nama Provision wajib diisi" })));
    }
    match st.db.upsert_provision(r.id.trim(), &r.script) {
        Ok(_) => (StatusCode::OK, Json(serde_json::json!({ "ok": true }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}
async fn acs_delete_provision(State(st): State<ApiState>, Path(id): Path<String>) -> impl IntoResponse {
    let _ = st.db.delete_provision(&id);
    Json(serde_json::json!({ "ok": true }))
}

async fn acs_list_vparams(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.db.list_virtual_parameters().unwrap_or_default())
}
async fn acs_save_vparam(
    State(st): State<ApiState>,
    Json(r): Json<crate::db::ScriptRecord>,
) -> impl IntoResponse {
    if r.id.trim().is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "ok": false, "error": "Nama Virtual Parameter wajib diisi" })));
    }
    match st.db.upsert_virtual_parameter(r.id.trim(), &r.script) {
        Ok(_) => (StatusCode::OK, Json(serde_json::json!({ "ok": true }))),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}
async fn acs_delete_vparam(State(st): State<ApiState>, Path(id): Path<String>) -> impl IntoResponse {
    let _ = st.db.delete_virtual_parameter(&id);
    Json(serde_json::json!({ "ok": true }))
}

async fn acs_list_files(State(st): State<ApiState>) -> impl IntoResponse {
    Json(st.db.list_acs_files().unwrap_or_default())
}
async fn acs_upload_file(
    State(st): State<ApiState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let file_id = id.trim().to_string();
    if file_id.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Nama file wajib diisi" })),
        );
    }
    let dir = cwmp::files::files_dir();
    if let Err(e) = tokio::fs::create_dir_all(&dir).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        );
    }
    let path = cwmp::files::file_path(&file_id);
    if let Err(e) = tokio::fs::write(&path, &body).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        );
    }
    let h = |keys: &[&str]| -> String {
        for key in keys {
            if let Some(v) = headers.get(*key).and_then(|v| v.to_str().ok()) {
                let t = v.trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
        }
        String::new()
    };
    let file_type = {
        let ft = h(&["x-file-type", "filetype", "fileType"]);
        if ft.is_empty() { "1 Firmware Upgrade Image".to_string() } else { ft }
    };
    let rec = crate::db::AcsFileRecord {
        id: file_id.clone(),
        file_type,
        oui: h(&["x-oui", "oui"]),
        product_class: h(&["x-product-class", "productclass", "productClass"]),
        version: h(&["x-version", "version"]),
        size: body.len() as i64,
    };
    if let Err(e) = st.db.upsert_acs_file(&rec) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        );
    }
    (
        StatusCode::CREATED,
        Json(serde_json::json!({ "ok": true, "file": rec })),
    )
}
async fn acs_delete_file(State(st): State<ApiState>, Path(id): Path<String>) -> impl IntoResponse {
    let _ = tokio::fs::remove_file(cwmp::files::file_path(&id)).await;
    let _ = st.db.delete_acs_file(&id);
    Json(serde_json::json!({ "ok": true }))
}

async fn serve_static(Path(path): Path<String>) -> impl IntoResponse {
    let clean = path.trim_start_matches('/');
    if clean.is_empty() {
        return serve_asset("index.html");
    }
    if WebAssets::get(clean).is_none()
        && !clean.starts_with("api/")
        && (!clean.contains('.') || clean.starts_with("devices/"))
    {
        // SPA fallback: direct URL visits like /devices or /devices/<id> serve the app shell.
        return serve_asset("index.html");
    }
    serve_asset(clean)
}

fn serve_asset(path: &str) -> impl IntoResponse {
    match WebAssets::get(path) {
        Some(content) => {
            let mime = mime_guess::from_path(path).first_or_octet_stream();
            (
                StatusCode::OK,
                [(header::CONTENT_TYPE, mime.as_ref().to_string())],
                content.data.into_owned(),
            )
                .into_response()
        }
        None => (StatusCode::NOT_FOUND, "404 Not Found").into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::normalize_param_value_for_type;

    #[test]
    fn normalizes_boolean_and_numeric_values() {
        assert_eq!(normalize_param_value_for_type("false", "xsd:boolean", None), "false");
        assert_eq!(normalize_param_value_for_type("0", "boolean", None), "false");
        assert_eq!(normalize_param_value_for_type("Disable", "xsd:boolean", None), "false");
        assert_eq!(normalize_param_value_for_type("1", "xsd:boolean", None), "true");
        assert_eq!(normalize_param_value_for_type("true", "xsd:boolean", None), "true");
        assert_eq!(
            normalize_param_value_for_type(" 42 ", "xsd:unsignedInt", None),
            "42"
        );
        assert_eq!(normalize_param_value_for_type(" Pa ss ", "xsd:string", None), " Pa ss ");
        // Keep the CPE's own boolean lexical style (1/0) when it reports that style.
        assert_eq!(
            normalize_param_value_for_type("disable", "xsd:boolean", Some("1")),
            "0"
        );
        assert_eq!(
            normalize_param_value_for_type("enable", "xsd:boolean", Some("0")),
            "1"
        );
        // CPEs that report true/false keep true/false.
        assert_eq!(
            normalize_param_value_for_type("0", "xsd:boolean", Some("true")),
            "false"
        );
    }
}
