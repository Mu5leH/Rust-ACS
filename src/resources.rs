use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::ffi::CString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const SAMPLE_INTERVAL_SECS: u64 = 2;
const HISTORY_LIMIT: usize = 150;

#[derive(Clone)]
pub struct ResourceMonitor {
    inner: Arc<Mutex<MonitorState>>,
    db_path: PathBuf,
}

struct MonitorState {
    previous: Option<RawCounters>,
    history: VecDeque<ResourceSnapshot>,
}

struct RawCounters {
    at: Instant,
    cpu_total_ticks: u64,
    cpu_idle_ticks: u64,
    process_ticks: u64,
    network: HashMap<String, (u64, u64)>,
    network_rx_total: u64,
    network_tx_total: u64,
}

#[derive(Clone, Serialize)]
pub struct ResourceReport {
    pub sample_interval_ms: u64,
    pub current: ResourceSnapshot,
    pub history: Vec<ResourceSnapshot>,
}

#[derive(Clone, Serialize)]
pub struct ResourceSnapshot {
    pub timestamp: u64,
    pub server: ServerStats,
    pub app: AppStats,
    pub disk: DiskStats,
    pub database: DbStats,
    pub network: NetworkStats,
}

#[derive(Clone, Serialize)]
pub struct ServerStats {
    pub hostname: String,
    pub os: String,
    pub kernel: String,
    pub cpu_cores: usize,
    pub cpu_percent: f64,
    pub load_average: [f64; 3],
    pub memory_total_bytes: u64,
    pub memory_used_bytes: u64,
    pub memory_available_bytes: u64,
    pub memory_percent: f64,
    pub swap_total_bytes: u64,
    pub swap_used_bytes: u64,
    pub swap_percent: f64,
    pub uptime_seconds: u64,
}

#[derive(Clone, Serialize)]
pub struct AppStats {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f64,
    pub cpu_per_core_percent: f64,
    pub cpu_time_seconds: f64,
    pub memory_rss_bytes: u64,
    pub memory_virtual_bytes: u64,
    pub memory_percent: f64,
    pub threads: u64,
    pub open_fds: u64,
    pub io_read_bytes: u64,
    pub io_write_bytes: u64,
}

#[derive(Clone, Serialize)]
pub struct DiskStats {
    pub path: String,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub free_bytes: u64,
    pub percent: f64,
}

#[derive(Clone, Serialize)]
pub struct DbStats {
    pub path: String,
    pub size_bytes: u64,
    pub wal_size_bytes: u64,
    pub total_size_bytes: u64,
}

#[derive(Clone, Serialize)]
pub struct NetworkStats {
    pub rx_bytes: u64,
    pub tx_bytes: u64,
    pub rx_bytes_per_sec: f64,
    pub tx_bytes_per_sec: f64,
    pub interfaces: Vec<NetworkInterface>,
}

#[derive(Clone, Serialize)]
pub struct NetworkInterface {
    pub name: String,
    pub rx_bytes: u64,
    pub tx_bytes: u64,
    pub rx_bytes_per_sec: f64,
    pub tx_bytes_per_sec: f64,
}

impl ResourceMonitor {
    pub fn new(db_path: &str) -> Self {
        Self {
            inner: Arc::new(Mutex::new(MonitorState {
                previous: None,
                history: VecDeque::with_capacity(HISTORY_LIMIT),
            })),
            db_path: PathBuf::from(db_path),
        }
    }

    pub fn sample(&self) -> ResourceSnapshot {
        let mut guard = self.inner.lock().expect("resource monitor mutex");
        let snapshot = collect_snapshot(&mut guard, &self.db_path);
        guard.history.push_back(snapshot.clone());
        while guard.history.len() > HISTORY_LIMIT {
            guard.history.pop_front();
        }
        snapshot
    }

    pub fn latest_or_sample(&self) -> ResourceSnapshot {
        let mut guard = self.inner.lock().expect("resource monitor mutex");
        if let Some(snapshot) = guard.history.back().cloned() {
            return snapshot;
        }
        let snapshot = collect_snapshot(&mut guard, &self.db_path);
        guard.history.push_back(snapshot.clone());
        snapshot
    }

    pub fn report(&self) -> ResourceReport {
        let current = self.latest_or_sample();
        let guard = self.inner.lock().expect("resource monitor mutex");
        let history: Vec<ResourceSnapshot> = guard.history.iter().cloned().collect();
        ResourceReport {
            sample_interval_ms: SAMPLE_INTERVAL_SECS * 1000,
            current,
            history,
        }
    }
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn read_trimmed(path: &str) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn hostname() -> String {
    read_trimmed("/proc/sys/kernel/hostname").unwrap_or_else(|| "server".to_string())
}

fn kernel_version() -> String {
    read_trimmed("/proc/sys/kernel/osrelease").unwrap_or_else(|| "-".to_string())
}

fn os_name() -> String {
    if let Ok(content) = fs::read_to_string("/etc/os-release") {
        for line in content.lines() {
            if let Some(value) = line.strip_prefix("PRETTY_NAME=") {
                return value.trim_matches('"').to_string();
            }
        }
    }
    std::env::consts::OS.to_string()
}

fn cpu_core_count() -> usize {
    if let Ok(content) = fs::read_to_string("/proc/cpuinfo") {
        let count = content
            .lines()
            .filter(|line| line.trim_start().starts_with("processor"))
            .count();
        if count > 0 {
            return count;
        }
    }
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
}

fn cpu_ticks() -> (u64, u64) {
    let content = match fs::read_to_string("/proc/stat") {
        Ok(content) => content,
        Err(_) => return (0, 0),
    };
    let Some(line) = content.lines().next() else {
        return (0, 0);
    };
    let mut fields = line.split_whitespace();
    fields.next(); // "cpu"
    let values: Vec<u64> = fields.filter_map(|v| v.parse::<u64>().ok()).collect();
    if values.len() < 4 {
        return (0, 0);
    }
    // user, nice, system, idle, iowait, irq, softirq, steal, guest, guest_nice
    let idle = values[3] + values.get(4).copied().unwrap_or(0);
    let total: u64 = values.iter().take(8).sum();
    (total, idle)
}

fn load_average() -> [f64; 3] {
    let content = match fs::read_to_string("/proc/loadavg") {
        Ok(content) => content,
        Err(_) => return [0.0, 0.0, 0.0],
    };
    let mut parts = content.split_whitespace();
    [
        parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0),
        parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0),
        parts.next().and_then(|v| v.parse().ok()).unwrap_or(0.0),
    ]
}

fn uptime_seconds() -> u64 {
    fs::read_to_string("/proc/uptime")
        .ok()
        .and_then(|content| {
            content
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .map(|v| v.max(0.0) as u64)
        .unwrap_or(0)
}

struct MemoryInfo {
    total: u64,
    available: u64,
    swap_total: u64,
    swap_free: u64,
}

fn memory_info() -> MemoryInfo {
    let content = match fs::read_to_string("/proc/meminfo") {
        Ok(content) => content,
        Err(_) => {
            return MemoryInfo {
                total: 0,
                available: 0,
                swap_total: 0,
                swap_free: 0,
            }
        }
    };
    let mut mem_total = 0u64;
    let mut mem_available = None;
    let mut mem_free = 0u64;
    let mut buffers = 0u64;
    let mut cached = 0u64;
    let mut sreclaimable = 0u64;
    let mut swap_total = 0u64;
    let mut swap_free = 0u64;

    for line in content.lines() {
        let Some((key, rest)) = line.split_once(':') else {
            continue;
        };
        let value = rest
            .split_whitespace()
            .next()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        match key {
            "MemTotal" => mem_total = value,
            "MemAvailable" => mem_available = Some(value),
            "MemFree" => mem_free = value,
            "Buffers" => buffers = value,
            "Cached" => cached = value,
            "SReclaimable" => sreclaimable = value,
            "SwapTotal" => swap_total = value,
            "SwapFree" => swap_free = value,
            _ => {}
        }
    }

    let available = mem_available.unwrap_or_else(|| {
        mem_free
            .saturating_add(buffers)
            .saturating_add(cached)
            .saturating_add(sreclaimable)
    });

    MemoryInfo {
        total: mem_total * 1024,
        available: available * 1024,
        swap_total: swap_total * 1024,
        swap_free: swap_free * 1024,
    }
}

struct ProcessInfo {
    name: String,
    ticks: u64,
    rss_bytes: u64,
    virtual_bytes: u64,
    threads: u64,
    open_fds: u64,
    io_read_bytes: u64,
    io_write_bytes: u64,
}

fn clock_ticks_per_sec() -> f64 {
    let value = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };
    if value > 0 {
        value as f64
    } else {
        100.0
    }
}

fn process_info() -> ProcessInfo {
    let pid = std::process::id();
    let mut info = ProcessInfo {
        name: "rust-acs".to_string(),
        ticks: 0,
        rss_bytes: 0,
        virtual_bytes: 0,
        threads: 0,
        open_fds: 0,
        io_read_bytes: 0,
        io_write_bytes: 0,
    };

    if let Ok(stat) = fs::read_to_string(format!("/proc/{pid}/stat")) {
        if let Some(open) = stat.find('(') {
            if let Some(close) = stat.rfind(')') {
                if close > open {
                    info.name = stat[open + 1..close].to_string();
                }
                let rest = &stat[close + 1..];
                let fields: Vec<&str> = rest.split_whitespace().collect();
                // fields[0] = state (field 3), fields[11] = utime (field 14),
                // fields[12] = stime (field 15), fields[17] = num_threads (field 20).
                let utime = fields
                    .get(11)
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0);
                let stime = fields
                    .get(12)
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0);
                info.ticks = utime.saturating_add(stime);
                info.threads = fields
                    .get(17)
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0);
            }
        }
    }

    if let Ok(status) = fs::read_to_string(format!("/proc/{pid}/status")) {
        for line in status.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                info.rss_bytes = rest
                    .split_whitespace()
                    .next()
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0)
                    * 1024;
            } else if let Some(rest) = line.strip_prefix("VmSize:") {
                info.virtual_bytes = rest
                    .split_whitespace()
                    .next()
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0)
                    * 1024;
            } else if let Some(rest) = line.strip_prefix("Threads:") {
                if info.threads == 0 {
                    info.threads = rest.trim().parse::<u64>().unwrap_or(0);
                }
            }
        }
    }

    if let Ok(entries) = fs::read_dir(format!("/proc/{pid}/fd")) {
        info.open_fds = entries.filter_map(|entry| entry.ok()).count() as u64;
    }

    if let Ok(io) = fs::read_to_string(format!("/proc/{pid}/io")) {
        for line in io.lines() {
            if let Some(rest) = line.strip_prefix("read_bytes:") {
                info.io_read_bytes = rest.trim().parse::<u64>().unwrap_or(0);
            } else if let Some(rest) = line.strip_prefix("write_bytes:") {
                info.io_write_bytes = rest.trim().parse::<u64>().unwrap_or(0);
            }
        }
    }

    info
}

fn network_counters() -> Vec<NetworkInterface> {
    let content = match fs::read_to_string("/proc/net/dev") {
        Ok(content) => content,
        Err(_) => return Vec::new(),
    };
    let mut interfaces = Vec::new();
    for line in content.lines().skip(2) {
        let Some((name_part, rest)) = line.split_once(':') else {
            continue;
        };
        let name = name_part.trim().to_string();
        if name.is_empty() || name == "lo" {
            continue;
        }
        let fields: Vec<&str> = rest.split_whitespace().collect();
        if fields.len() < 16 {
            continue;
        }
        let rx_bytes = fields[0].parse::<u64>().unwrap_or(0);
        let tx_bytes = fields[8].parse::<u64>().unwrap_or(0);
        interfaces.push(NetworkInterface {
            name,
            rx_bytes,
            tx_bytes,
            rx_bytes_per_sec: 0.0,
            tx_bytes_per_sec: 0.0,
        });
    }
    interfaces
}

fn disk_stats(path: &Path) -> DiskStats {
    let display = path.to_string_lossy().to_string();
    let Ok(c_path) = CString::new(path.as_os_str().to_string_lossy().as_bytes()) else {
        return DiskStats {
            path: display,
            total_bytes: 0,
            used_bytes: 0,
            free_bytes: 0,
            percent: 0.0,
        };
    };
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
    if rc != 0 {
        return DiskStats {
            path: display,
            total_bytes: 0,
            used_bytes: 0,
            free_bytes: 0,
            percent: 0.0,
        };
    }
    let frsize = stat.f_frsize as u64;
    let total = (stat.f_blocks as u64).saturating_mul(frsize);
    let free = (stat.f_bavail as u64).saturating_mul(frsize);
    let used = total.saturating_sub((stat.f_bfree as u64).saturating_mul(frsize));
    let percent = if total > 0 {
        (used as f64 / total as f64) * 100.0
    } else {
        0.0
    };
    DiskStats {
        path: display,
        total_bytes: total,
        used_bytes: used,
        free_bytes: free,
        percent,
    }
}

fn file_size(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn db_stats(db_path: &Path) -> DbStats {
    let path = db_path.to_string_lossy().to_string();
    let size = file_size(db_path);
    let wal_path = PathBuf::from(format!("{}-wal", db_path.to_string_lossy()));
    let wal_size = file_size(&wal_path);
    DbStats {
        path,
        size_bytes: size,
        wal_size_bytes: wal_size,
        total_size_bytes: size.saturating_add(wal_size),
    }
}

fn collect_snapshot(state: &mut MonitorState, db_path: &Path) -> ResourceSnapshot {
    let now = Instant::now();
    let timestamp = now_epoch_ms();
    let elapsed = state
        .previous
        .as_ref()
        .map(|prev| now.saturating_duration_since(prev.at).as_secs_f64())
        .filter(|secs| *secs > 0.05);

    let (cpu_total, cpu_idle) = cpu_ticks();
    let cpu_cores = cpu_core_count().max(1);
    let memory = memory_info();
    let process = process_info();
    let interfaces_raw = network_counters();
    let hz = clock_ticks_per_sec();

    let mut interfaces = interfaces_raw;
    let rx_total: u64 = interfaces.iter().map(|i| i.rx_bytes).sum();
    let tx_total: u64 = interfaces.iter().map(|i| i.tx_bytes).sum();

    let mut cpu_percent = 0.0;
    let mut app_cpu_percent = 0.0;
    let mut app_cpu_per_core_percent = 0.0;
    let mut rx_rate = 0.0;
    let mut tx_rate = 0.0;

    if let Some(prev) = state.previous.as_ref() {
        if let Some(elapsed) = elapsed {
            let total_delta = cpu_total.saturating_sub(prev.cpu_total_ticks);
            let idle_delta = cpu_idle.saturating_sub(prev.cpu_idle_ticks);
            if total_delta > 0 {
                let busy = total_delta.saturating_sub(idle_delta);
                cpu_percent = (busy as f64 / total_delta as f64) * 100.0;
            }

            let proc_delta = process.ticks.saturating_sub(prev.process_ticks);
            app_cpu_per_core_percent = (proc_delta as f64 / hz / elapsed) * 100.0;
            // Same scale as server CPU: percentage of total CPU capacity across all cores.
            app_cpu_percent = if total_delta > 0 {
                (proc_delta as f64 / total_delta as f64) * 100.0
            } else {
                app_cpu_per_core_percent / cpu_cores as f64
            };

            rx_rate = rx_total.saturating_sub(prev.network_rx_total) as f64 / elapsed;
            tx_rate = tx_total.saturating_sub(prev.network_tx_total) as f64 / elapsed;

            for iface in interfaces.iter_mut() {
                if let Some((prev_rx, prev_tx)) = prev.network.get(&iface.name) {
                    iface.rx_bytes_per_sec =
                        iface.rx_bytes.saturating_sub(*prev_rx) as f64 / elapsed;
                    iface.tx_bytes_per_sec =
                        iface.tx_bytes.saturating_sub(*prev_tx) as f64 / elapsed;
                }
            }
        }
    }

    interfaces.sort_by(|a, b| {
        let a_total = a.rx_bytes_per_sec + a.tx_bytes_per_sec;
        let b_total = b.rx_bytes_per_sec + b.tx_bytes_per_sec;
        b_total
            .partial_cmp(&a_total)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let network_map: HashMap<String, (u64, u64)> = interfaces
        .iter()
        .map(|i| (i.name.clone(), (i.rx_bytes, i.tx_bytes)))
        .collect();

    state.previous = Some(RawCounters {
        at: now,
        cpu_total_ticks: cpu_total,
        cpu_idle_ticks: cpu_idle,
        process_ticks: process.ticks,
        network: network_map,
        network_rx_total: rx_total,
        network_tx_total: tx_total,
    });

    let memory_used = memory.total.saturating_sub(memory.available);
    let memory_percent = if memory.total > 0 {
        (memory_used as f64 / memory.total as f64) * 100.0
    } else {
        0.0
    };
    let swap_used = memory.swap_total.saturating_sub(memory.swap_free);
    let swap_percent = if memory.swap_total > 0 {
        (swap_used as f64 / memory.swap_total as f64) * 100.0
    } else {
        0.0
    };
    let app_memory_percent = if memory.total > 0 {
        (process.rss_bytes as f64 / memory.total as f64) * 100.0
    } else {
        0.0
    };

    let disk_path = db_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let disk = disk_stats(&disk_path);
    let database = db_stats(db_path);

    ResourceSnapshot {
        timestamp,
        server: ServerStats {
            hostname: hostname(),
            os: os_name(),
            kernel: kernel_version(),
            cpu_cores,
            cpu_percent,
            load_average: load_average(),
            memory_total_bytes: memory.total,
            memory_used_bytes: memory_used,
            memory_available_bytes: memory.available,
            memory_percent,
            swap_total_bytes: memory.swap_total,
            swap_used_bytes: swap_used,
            swap_percent,
            uptime_seconds: uptime_seconds(),
        },
        app: AppStats {
            pid: std::process::id(),
            name: process.name,
            cpu_percent: app_cpu_percent,
            cpu_per_core_percent: app_cpu_per_core_percent,
            cpu_time_seconds: process.ticks as f64 / hz,
            memory_rss_bytes: process.rss_bytes,
            memory_virtual_bytes: process.virtual_bytes,
            memory_percent: app_memory_percent,
            threads: process.threads,
            open_fds: process.open_fds,
            io_read_bytes: process.io_read_bytes,
            io_write_bytes: process.io_write_bytes,
        },
        disk,
        database,
        network: NetworkStats {
            rx_bytes: rx_total,
            tx_bytes: tx_total,
            rx_bytes_per_sec: rx_rate,
            tx_bytes_per_sec: tx_rate,
            interfaces,
        },
    }
}

pub fn sample_interval() -> Duration {
    Duration::from_secs(SAMPLE_INTERVAL_SECS)
}
