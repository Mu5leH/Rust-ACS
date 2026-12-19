mod api;
mod cwmp;
mod db;
mod integrations;
mod nbi;
mod resources;
mod util;
mod vendor;

use axum::{
    extract::DefaultBodyLimit,
    routing::{get, post},
    Router,
};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tracing::info;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli_args: Vec<String> = std::env::args().skip(1).collect();
    if cli_args
        .iter()
        .any(|a| a == "--version" || a == "-V" || a == "version")
    {
        println!("rust-acs {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    let vacuum_mode = cli_args.iter().any(|a| a == "--vacuum");
    let maintenance_mode = vacuum_mode || cli_args.iter().any(|a| a == "--maintenance");

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "rust_acs=info,tower_http=info".into()),
        )
        .init();

    let cwmp_port: u16 = std::env::var("CWMP_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(7547);
    let admin_port: u16 = std::env::var("ADMIN_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(15100);
    let nbi_port: u16 = std::env::var("NBI_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(7557);
    let db_path = std::env::var("DB_PATH").unwrap_or_else(|_| "rust-acs.db".to_string());
    let profiles_dir = std::env::var("PROFILES_DIR").ok();
    let fault_retention_days: i64 = std::env::var("FAULT_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: i64| v.clamp(0, 3650))
        .unwrap_or(30);
    let fault_retention_max_rows: i64 = std::env::var("FAULT_RETENTION_MAX_ROWS")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: i64| v.clamp(0, 1_000_000))
        .unwrap_or(5000);
    let maintenance_interval_secs: u64 = std::env::var("DB_MAINTENANCE_INTERVAL_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: u64| v.clamp(60, 7 * 24 * 3600))
        .unwrap_or(3600);

    let database = db::Db::open(&db_path)?;
    if maintenance_mode {
        let before = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
        let faults_removed = database.prune_faults(fault_retention_days, fault_retention_max_rows)?;
        let orphan_settings = database.cleanup_orphan_device_settings()?;
        database.optimize()?;
        if vacuum_mode {
            println!("Running VACUUM on {} ...", db_path);
            database.vacuum()?;
        }
        let _ = database.checkpoint_wal_truncate();
        let after = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
        println!(
            "Maintenance selesai: faults_removed={}, orphan_settings_removed={}, db_size={} -> {} bytes",
            faults_removed, orphan_settings, before, after
        );
        return Ok(());
    }
    let vendor_engine = vendor::VendorEngine::load(profiles_dir.as_deref(), Some(database.clone()));

    info!(
        "Loaded {} ONT vendor profiles (DB: {})",
        vendor_engine.len(),
        db_path
    );
    if let Ok(s) = database.get_all_settings() {
        let cu = s.get("cr_username").filter(|v| !v.trim().is_empty()).map(|v| v.as_str()).unwrap_or("acs");
        let cp = s.get("cr_password").filter(|v| !v.trim().is_empty()).map(|v| v.as_str()).unwrap_or("acs123");
        cwmp::set_global_cr_creds(cu, cp);
    }

    if let Ok(count) = database.recover_interrupted_tasks() {
        if count > 0 {
            info!("Recovered {} interrupted CWMP task(s) into pending queue", count);
        }
    }
    if let Ok(count) = database.dedupe_pending_refresh_tasks() {
        if count > 0 {
            info!("Deduplicated {} duplicate pending refresh task(s)", count);
        }
    }
    if let Ok(count) = database.prune_faults(fault_retention_days, fault_retention_max_rows) {
        if count > 0 {
            info!("Pruned {} fault(s) by retention policy", count);
        }
    }
    if let Ok(count) = database.cleanup_orphan_device_settings() {
        if count > 0 {
            info!("Removed {} orphan device setting(s)", count);
        }
    }
    let _ = database.optimize();

    let session_timeout_secs: u64 = std::env::var("CWMP_SESSION_TIMEOUT_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .filter(|v| *v >= 5)
        .unwrap_or(300);
    let task_timeout_secs: i64 = std::env::var("CWMP_TASK_TIMEOUT_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .filter(|v| *v >= 5)
        .unwrap_or(120);
    let transfer_timeout_secs: i64 = std::env::var("CWMP_TRANSFER_TIMEOUT_SECS")
        .ok()
        .and_then(|v| v.parse().ok())
        .filter(|v| *v >= 30)
        .unwrap_or(1800);
    let cwmp_max_body_bytes: usize = std::env::var("CWMP_MAX_BODY_BYTES")
        .ok()
        .and_then(|v| v.parse().ok())
        .map(|v: usize| v.clamp(64 * 1024, 64 * 1024 * 1024))
        .unwrap_or(8 * 1024 * 1024);

    let cwmp_state = cwmp::CwmpState {
        db: database.clone(),
        vendor: vendor_engine.clone(),
        sessions: Arc::new(Mutex::new(HashMap::new())),
        session_timeout: std::time::Duration::from_secs(session_timeout_secs),
        device_locks: Arc::new(
            (0..64)
                .map(|_| tokio::sync::Mutex::new(()))
                .collect::<Vec<_>>(),
        ),
    };
    let cleanup_state = cwmp_state.clone();
    let api_cwmp_sessions = cwmp_state.sessions.clone();
    let cwmp_app = Router::new()
        .route("/", post(cwmp::cwmp_handler))
        .route("/acs-files/{token}", get(cwmp::serve_acs_file))
        .route("/{*path}", post(cwmp::cwmp_handler))
        .layer(DefaultBodyLimit::max(cwmp_max_body_bytes))
        .with_state(cwmp_state);

    let resource_monitor = resources::ResourceMonitor::new(&db_path);
    let sampler_monitor = resource_monitor.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(resources::sample_interval());
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            let monitor = sampler_monitor.clone();
            let _ = tokio::task::spawn_blocking(move || {
                monitor.sample();
            })
            .await;
        }
    });

    let api_state = api::ApiState {
        db: database.clone(),
        vendor: vendor_engine.clone(),
        auth_tokens: Arc::new(Mutex::new(std::collections::HashMap::new())),
        login_limits: Arc::new(Mutex::new(std::collections::HashMap::new())),
        sessions: api_cwmp_sessions,
        started_at: std::time::Instant::now(),
        resources: resource_monitor.clone(),
    };
    let admin_app = api::admin_router(api_state);
    let nbi_app = nbi::nbi_router(nbi::NbiState {
        db: database.clone(),
        vendor: vendor_engine.clone(),
    });

    let cwmp_addr = SocketAddr::from(([0, 0, 0, 0], cwmp_port));
    let admin_addr = SocketAddr::from(([0, 0, 0, 0], admin_port));
    let nbi_addr = SocketAddr::from(([0, 0, 0, 0], nbi_port));

    let cwmp_listener = tokio::net::TcpListener::bind(cwmp_addr).await?;
    let admin_listener = tokio::net::TcpListener::bind(admin_addr).await?;
    let nbi_listener = tokio::net::TcpListener::bind(nbi_addr).await?;

    // Keep SQLite WAL bounded under heavy CWMP write bursts (checkpoint can
    // otherwise starve while many ONTs are reporting concurrently).
    let checkpoint_db = database.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(5));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            let db = checkpoint_db.clone();
            let _ = tokio::task::spawn_blocking(move || {
                let _ = db.checkpoint_wal();
            })
            .await;
        }
    });

    // Sweep stale CWMP sessions and dispatched-but-unanswered tasks. A task
    // whose CPE never responds is requeued with backoff instead of staying
    // `running` forever.
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            cleanup_state.cleanup_sessions();
            let db = cleanup_state.db.clone();
            let _ = tokio::task::spawn_blocking(move || {
                let _ = db.timeout_stale_tasks(task_timeout_secs);
                let _ = db.timeout_pending_transfers(transfer_timeout_secs);
            })
            .await;
        }
    });

    // Periodic lightweight maintenance: fault retention, orphan settings, and
    // SQLite query-planner stats. VACUUM is deliberately CLI-only so operators
    // schedule it during a maintenance window.
    let maintenance_db = database.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(maintenance_interval_secs));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        ticker.tick().await;
        loop {
            ticker.tick().await;
            let db = maintenance_db.clone();
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(n) = db.prune_faults(fault_retention_days, fault_retention_max_rows) {
                    if n > 0 {
                        info!("Maintenance pruned {} old fault row(s)", n);
                    }
                }
                if let Ok(n) = db.cleanup_orphan_device_settings() {
                    if n > 0 {
                        info!("Maintenance removed {} orphan device setting(s)", n);
                    }
                }
                let _ = db.optimize();
            })
            .await;
        }
    });

    info!("⚡ Rust-ACS (Pure Rust) v{} started!", env!("CARGO_PKG_VERSION"));
    info!("   ├─ CWMP / TR-069 Server : http://0.0.0.0:{}", cwmp_port);
    info!("   ├─ GenieACS NBI API     : http://0.0.0.0:{}", nbi_port);
    info!("   └─ Admin Dashboard UI   : http://0.0.0.0:{}", admin_port);

    let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    tokio::spawn(async move {
        shutdown_signal().await;
        info!("Shutdown signal diterima, menghentikan server dengan aman...");
        let _ = shutdown_tx.send(true);
    });

    let cwmp_rx = shutdown_rx.clone();
    let nbi_rx = shutdown_rx.clone();
    let admin_rx = shutdown_rx;
    tokio::try_join!(
        async {
            axum::serve(
                cwmp_listener,
                cwmp_app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(wait_for_shutdown(cwmp_rx))
            .await
            .map_err(anyhow::Error::from)
        },
        async {
            axum::serve(nbi_listener, nbi_app)
                .with_graceful_shutdown(wait_for_shutdown(nbi_rx))
                .await
                .map_err(anyhow::Error::from)
        },
        async {
            axum::serve(
                admin_listener,
                admin_app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(wait_for_shutdown(admin_rx))
            .await
            .map_err(anyhow::Error::from)
        },
    )?;

    let _ = database.checkpoint_wal();
    info!("Rust-ACS berhenti dengan aman");
    Ok(())
}

async fn wait_for_shutdown(mut rx: tokio::sync::watch::Receiver<bool>) {
    while !*rx.borrow() {
        if rx.changed().await.is_err() {
            break;
        }
    }
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut term = match signal(SignalKind::terminate()) {
            Ok(sig) => sig,
            Err(_) => {
                let _ = tokio::signal::ctrl_c().await;
                return;
            }
        };
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = term.recv() => {}
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
