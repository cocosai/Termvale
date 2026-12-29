use crate::error::{CoreError, CoreResult};
use crate::logging::LogService;
use crate::models::{
    DiskUsage, DockerContainerInfo, DockerImageInfo, LogCategory, ProcessInfo, ServerTelemetry,
    ServiceStatus,
};
use crate::monitor::catalog::{SERVICE_CATALOG, matches_proc, matches_unit};
use crate::monitor::geo::GeoCache;
use crate::monitor::scripts::{META_CMD, SERVICES_CMD, TELEMETRY_CMD};
use crate::ssh::SshSession;
use crate::storage::DataStore;
use chrono::Utc;
use dashmap::DashMap;
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const SERVICES_REFRESH_INTERVAL: Duration = Duration::from_secs(15);

#[derive(Clone, Copy)]
struct PrevSample {
    at: Instant,
    cpu_total: u64,
    cpu_idle: u64,
    net_rx: u64,
    net_tx: u64,
}

#[derive(Clone, Default)]
struct CachedServerMeta {
    kernel_version: String,
    arch: String,
    cpu_model: String,
    virt_type: String,
    private_ip: String,
    nic_name: String,
    link_speed_mbps: Option<u32>,
}

#[derive(Clone)]
struct CachedServices {
    fetched_at: Instant,
    services: Vec<ServiceStatus>,
    docker_installed: bool,
    docker_containers: Vec<DockerContainerInfo>,
    docker_images: Vec<DockerImageInfo>,
}

/// Zero-agent remote server telemetry, hardware/geo overview, services & Docker inspector.
/// Serializes per-session polls via an async lock to prevent slow-link poll pileups and delta corruption.
pub struct MonitorService {
    prev_samples: DashMap<String, PrevSample>,
    meta_cache: DashMap<String, CachedServerMeta>,
    geo: GeoCache,
    services_cache: DashMap<String, CachedServices>,
    poll_locks: DashMap<String, Arc<Mutex<()>>>,
}

impl MonitorService {
    pub fn new() -> Self {
        Self {
            prev_samples: DashMap::new(),
            meta_cache: DashMap::new(),
            geo: GeoCache::default(),
            services_cache: DashMap::new(),
            poll_locks: DashMap::new(),
        }
    }

    pub async fn snapshot(
        &self,
        session: &Arc<SshSession>,
        store: &DataStore,
    ) -> CoreResult<ServerTelemetry> {
        let sid = &session.info.session_id;

        // Serialize per-session snapshots so overlapping slow polls never stack or corrupt CPU/Net deltas.
        let lock = self
            .poll_locks
            .entry(sid.clone())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone();
        let _guard = lock.lock().await;

        if session.has_exited() {
            return Err(CoreError::Ssh("Session closed".into()));
        }

        // 1. Fetch static hardware / NIC link speed ONCE per session (pure local, never blocked by outbound Geo-IP).
        let meta = if let Some(cached) = self.meta_cache.get(sid).map(|c| c.clone()) {
            cached
        } else {
            let parsed = match session.exec_command(META_CMD, Duration::from_secs(6)).await {
                Ok((out, _)) => parse_meta_output(&out),
                Err(_) if session.has_exited() => {
                    return Err(CoreError::Ssh("Session closed".into()));
                }
                Err(_) => CachedServerMeta::default(),
            };
            if session.has_exited() {
                return Err(CoreError::Ssh("Session closed".into()));
            }
            self.meta_cache.insert(sid.clone(), parsed.clone());
            parsed
        };

        // 2. Refresh running services & Docker inventory every 15s (race-free single lookup, ZERO `.unwrap()`).
        let cached_svc = self.services_cache.get(sid).map(|c| c.clone());
        let svc_data = match cached_svc {
            Some(c) if c.fetched_at.elapsed() < SERVICES_REFRESH_INTERVAL => c,
            _ => {
                let parsed = match session
                    .exec_command(SERVICES_CMD, Duration::from_secs(7))
                    .await
                {
                    Ok((out, _)) => parse_services_output(&out),
                    Err(_) if session.has_exited() => {
                        return Err(CoreError::Ssh("Session closed".into()));
                    }
                    Err(_) => CachedServices {
                        fetched_at: Instant::now(),
                        services: Vec::new(),
                        docker_installed: false,
                        docker_containers: Vec::new(),
                        docker_images: Vec::new(),
                    },
                };
                if session.has_exited() {
                    return Err(CoreError::Ssh("Session closed".into()));
                }
                self.services_cache.insert(sid.clone(), parsed.clone());
                parsed
            }
        };

        // 3. Fast 2s live CPU / Memory / Network / Disk / Processes sample.
        let (output, _) = session
            .exec_command(TELEMETRY_CMD, Duration::from_secs(8))
            .await?;

        let now = Instant::now();
        let prev = self.prev_samples.get(sid).map(|v| *v);
        let (mut telemetry, next_sample) = parse_telemetry_output(&output, now, prev);

        if let Some(sample) = next_sample
            && !session.has_exited()
        {
            self.prev_samples.insert(sid.clone(), sample);
        }

        telemetry.kernel_version = meta.kernel_version;
        telemetry.arch = meta.arch;
        telemetry.cpu_model = meta.cpu_model;
        telemetry.virt_type = meta.virt_type;
        telemetry.private_ip = meta.private_ip;
        if session.has_exited() {
            return Err(CoreError::Ssh("Session closed".into()));
        }
        self.geo
            .populate(session, store.allow_remote_geo_lookup(), &mut telemetry);
        telemetry.nic_name = meta.nic_name;
        telemetry.link_speed_mbps = meta.link_speed_mbps;
        telemetry.services = svc_data.services;
        telemetry.docker_installed = svc_data.docker_installed;
        telemetry.docker_containers = svc_data.docker_containers;
        telemetry.docker_images = svc_data.docker_images;

        Ok(telemetry)
    }

    pub async fn kill_process(
        &self,
        session: &SshSession,
        pid: u32,
        force: bool,
        logger: &LogService,
    ) -> CoreResult<()> {
        if pid <= 1 {
            return Err(CoreError::InvalidInput(
                "Refusing to kill system init process (PID <= 1)".into(),
            ));
        }
        let sig = if force { "-9" } else { "-15" };
        let cmd = format!("kill {sig} {pid}");
        let res = session
            .exec_command_full(&cmd, Duration::from_secs(5))
            .await?;
        if res.exit_code != 0 {
            let err_text = if !res.stderr.trim().is_empty() {
                res.stderr.trim().to_string()
            } else if !res.stdout.trim().is_empty() {
                res.stdout.trim().to_string()
            } else {
                format!("kill {sig} {pid} exited with code {}", res.exit_code)
            };
            return Err(CoreError::Ssh(err_text));
        }

        logger.info(
            LogCategory::Ssh,
            Some(session.info.session_id.clone()),
            format!("Sent signal {sig} to remote PID {pid}"),
        );
        Ok(())
    }

    pub fn clear_remote_geo(&self) {
        self.geo.clear();
    }

    pub fn clear_session(&self, session_id: &str) {
        self.geo.clear_session(session_id);
        self.prev_samples.remove(session_id);
        self.meta_cache.remove(session_id);
        self.services_cache.remove(session_id);
        self.poll_locks.remove(session_id);
    }
}

impl Default for MonitorService {
    fn default() -> Self {
        Self::new()
    }
}

fn is_virtual_container_iface(iface: &str) -> bool {
    let low = iface.to_ascii_lowercase();
    low == "lo"
        || low.starts_with("docker")
        || low.starts_with("veth")
        || low.starts_with("br-")
        || low.starts_with("virbr")
        || low.starts_with("cni")
        || low.starts_with("flannel")
        || low.starts_with("cali")
        || low.starts_with("kube")
        || low.starts_with("podman")
}

fn parse_speed_mbps(raw: &str) -> Option<u32> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(v) = trimmed.parse::<i64>() {
        return if v > 0 && v <= 1_000_000 {
            Some(v as u32)
        } else {
            None
        };
    }
    let lower = trimmed.to_ascii_lowercase();
    let digits: String = lower.chars().take_while(|c| c.is_ascii_digit()).collect();
    let val = digits.parse::<u32>().ok()?;
    if val == 0 {
        return None;
    }
    if lower.contains("gb") {
        Some(val.saturating_mul(1000))
    } else {
        Some(val)
    }
}

fn is_meta_section(line: &str) -> bool {
    matches!(
        line,
        "===KERNEL==="
            | "===ARCH==="
            | "===CPUMODEL==="
            | "===VIRT==="
            | "===PRIVIP==="
            | "===NIC==="
            | "===SPEED==="
    )
}

fn is_services_section(line: &str) -> bool {
    matches!(
        line,
        "===ALLPS==="
            | "===PORTS==="
            | "===SYSTEMD==="
            | "===WG==="
            | "===DOCKER_OK==="
            | "===DOCKER_PS==="
            | "===DOCKER_IMG==="
    )
}

fn is_telemetry_section(line: &str) -> bool {
    matches!(
        line,
        "===HOST==="
            | "===OS==="
            | "===UPTIME==="
            | "===CORES==="
            | "===STAT==="
            | "===LOAD==="
            | "===MEM==="
            | "===NET==="
            | "===DF==="
            | "===PS==="
    )
}

fn parse_meta_output(raw: &str) -> CachedServerMeta {
    let mut section = "";
    let mut meta = CachedServerMeta::default();

    for line in raw.lines() {
        let trimmed = line.trim();
        if is_meta_section(trimmed) {
            section = trimmed;
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }

        match section {
            "===KERNEL===" if meta.kernel_version.is_empty() => {
                meta.kernel_version = trimmed.to_string();
            }
            "===ARCH===" if meta.arch.is_empty() => {
                meta.arch = trimmed.to_string();
            }
            "===CPUMODEL===" if meta.cpu_model.is_empty() => {
                meta.cpu_model = trimmed.to_string();
            }
            "===VIRT===" if meta.virt_type.is_empty() => {
                meta.virt_type = if trimmed.eq_ignore_ascii_case("none") {
                    "Bare Metal".to_string()
                } else {
                    trimmed.to_uppercase()
                };
            }
            "===PRIVIP===" if meta.private_ip.is_empty() => {
                meta.private_ip = trimmed.to_string();
            }
            "===NIC===" if meta.nic_name.is_empty() => {
                meta.nic_name = trimmed.to_string();
            }
            "===SPEED===" if meta.link_speed_mbps.is_none() => {
                meta.link_speed_mbps = parse_speed_mbps(trimmed);
            }
            _ => {}
        }
    }

    meta
}

fn extract_port_from_addr(addr: &str) -> Option<u16> {
    let (_, port_str) = addr.rsplit_once(':')?;
    let port = port_str.trim_end_matches(']').parse::<u16>().ok()?;
    if port > 0 { Some(port) } else { None }
}

fn parse_ss_ports(lines: &[&str]) -> (HashMap<u32, BTreeSet<u16>>, HashMap<String, BTreeSet<u16>>) {
    let mut by_pid: HashMap<u32, BTreeSet<u16>> = HashMap::new();
    let mut by_proc: HashMap<String, BTreeSet<u16>> = HashMap::new();

    for line in lines {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("Netid")
            || trimmed.starts_with("Proto")
            || trimmed.starts_with("Active")
        {
            continue;
        }
        let cols: Vec<&str> = trimmed.split_whitespace().collect();
        if cols.len() < 5 {
            continue;
        }
        // `ss -tulnp`: Netid State Recv-Q Send-Q Local Peer (cols[1] is non-numeric State, Local is cols[4]).
        // `netstat -tulnp`: Proto Recv-Q Send-Q Local Foreign (cols[1] is numeric Recv-Q, Local is cols[3]).
        let is_netstat = cols[1].chars().all(|c| c.is_ascii_digit());
        let port = if is_netstat {
            extract_port_from_addr(cols[3]).or_else(|| extract_port_from_addr(cols[4]))
        } else {
            extract_port_from_addr(cols[4]).or_else(|| extract_port_from_addr(cols[3]))
        };
        let Some(port) = port else { continue };

        if let Some(users_idx) = trimmed.find("users:(") {
            let slice = &trimmed[users_idx + 7..];
            // Matches EVERY worker entry inside `users:(("nginx",pid=1,fd=6),("nginx",pid=2,fd=6))`.
            for part in slice.split("(\"") {
                if let Some((pname, rest)) = part.split_once('"') {
                    let pname_low = pname.to_ascii_lowercase();
                    by_proc.entry(pname_low).or_default().insert(port);
                    if let Some(pid_pos) = rest.find("pid=") {
                        let digits: String = rest[pid_pos + 4..]
                            .chars()
                            .take_while(|c| c.is_ascii_digit())
                            .collect();
                        if let Ok(pid) = digits.parse::<u32>() {
                            by_pid.entry(pid).or_default().insert(port);
                        }
                    }
                }
            }
        } else if let Some((pid, prog)) = cols.iter().skip(5).find_map(|tok| {
            let (pid_str, prog) = tok.split_once('/')?;
            let pid = pid_str.parse::<u32>().ok()?;
            Some((pid, prog))
        }) {
            by_pid.entry(pid).or_default().insert(port);
            let clean = prog.trim_end_matches(':').to_ascii_lowercase();
            if !clean.is_empty() {
                by_proc.entry(clean).or_default().insert(port);
            }
        }
    }

    (by_pid, by_proc)
}

fn parse_services_output(raw: &str) -> CachedServices {
    let mut section = "";
    let mut ps_lines: Vec<&str> = Vec::new();
    let mut port_lines: Vec<&str> = Vec::new();
    let mut systemd_lines: Vec<&str> = Vec::new();
    let mut wg_lines: Vec<&str> = Vec::new();
    let mut docker_installed = false;
    let mut docker_containers = Vec::new();
    let mut docker_images = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if is_services_section(trimmed) {
            section = trimmed;
            if section == "===DOCKER_OK===" {
                docker_installed = true;
            }
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        match section {
            "===ALLPS===" => ps_lines.push(trimmed),
            "===PORTS===" => port_lines.push(trimmed),
            "===SYSTEMD===" => systemd_lines.push(trimmed),
            "===WG===" => wg_lines.push(trimmed),
            "===DOCKER_PS===" => {
                let parts: Vec<&str> = line.split('\t').collect();
                if parts.len() >= 5 {
                    docker_containers.push(DockerContainerInfo {
                        id: parts[0].trim().to_string(),
                        name: parts[1].trim().to_string(),
                        image: parts[2].trim().to_string(),
                        state: parts[3].trim().to_ascii_lowercase(),
                        status: parts[4].trim().to_string(),
                        ports: parts
                            .get(5)
                            .map(|s| s.trim().to_string())
                            .unwrap_or_default(),
                    });
                }
            }
            "===DOCKER_IMG===" => {
                let parts: Vec<&str> = line.split('\t').collect();
                if parts.len() >= 4 {
                    docker_images.push(DockerImageInfo {
                        repository: parts[0].trim().to_string(),
                        tag: parts[1].trim().to_string(),
                        id: parts[2].trim().to_string(),
                        size: parts[3].trim().to_string(),
                    });
                }
            }
            _ => {}
        }
    }

    let (ports_by_pid, ports_by_proc) = parse_ss_ports(&port_lines);

    struct ProcRow {
        pid: u32,
        rss_kb: u64,
        comm_low: String,
        args_low: String,
    }

    let mut procs = Vec::with_capacity(ps_lines.len());
    for line in ps_lines {
        let tokens: Vec<&str> = line.split_whitespace().collect();
        if tokens.len() >= 4
            && let Ok(pid) = tokens[0].parse::<u32>()
        {
            let rss_kb = tokens[1].parse::<u64>().unwrap_or(0);
            let comm_low = tokens[2].to_ascii_lowercase();
            let args_low = tokens[3..].join(" ").to_ascii_lowercase();
            procs.push(ProcRow {
                pid,
                rss_kb,
                comm_low,
                args_low,
            });
        }
    }

    let mut unit_states: Vec<(String, String)> = Vec::new();
    for line in systemd_lines {
        let cleaned = line.trim_start_matches(|c: char| !c.is_ascii_alphanumeric());
        let cols: Vec<&str> = cleaned.split_whitespace().collect();
        if cols.len() >= 4 {
            let unit = cols[0].trim_end_matches(".service").to_ascii_lowercase();
            let active = cols[2].to_ascii_lowercase();
            unit_states.push((unit, active));
        }
    }

    let has_wg_iface = !wg_lines.is_empty();
    let mut services = Vec::new();

    for entry in SERVICE_CATALOG {
        let mut matched_pids: Vec<u32> = Vec::new();
        let mut total_rss: u64 = 0;
        let mut ports: BTreeSet<u16> = BTreeSet::new();

        for p in &procs {
            let hit = entry
                .proc_matches
                .iter()
                .any(|needle| matches_proc(entry.id, needle, &p.comm_low, &p.args_low));
            if hit {
                matched_pids.push(p.pid);
                total_rss = total_rss.saturating_add(p.rss_kb);
                if let Some(ps) = ports_by_pid.get(&p.pid) {
                    ports.extend(ps.iter().copied());
                }
            }
        }

        for needle in entry.proc_matches {
            if let Some(ps) = ports_by_proc.get(*needle) {
                ports.extend(ps.iter().copied());
            }
        }

        let mut unit_state: Option<&str> = None;
        for (unit, active) in &unit_states {
            if entry.unit_matches.iter().any(|u| matches_unit(unit, u)) {
                if active == "active" {
                    unit_state = Some("running");
                    break;
                } else if active == "failed" {
                    unit_state = Some("failed");
                } else if unit_state.is_none() {
                    unit_state = Some("stopped");
                }
            }
        }

        let is_wg_up = entry.id == "wireguard" && has_wg_iface;
        let status = if !matched_pids.is_empty() || is_wg_up {
            "running"
        } else if let Some(st) = unit_state {
            st
        } else {
            continue;
        };

        services.push(ServiceStatus {
            name: entry.id.to_string(),
            display_name: entry.display_name.to_string(),
            category: entry.category.to_string(),
            status: status.to_string(),
            ports: ports.into_iter().take(6).collect(),
            memory_kb: total_rss,
            pids: if is_wg_up && matched_pids.is_empty() {
                wg_lines.len() as u32
            } else {
                matched_pids.len() as u32
            },
        });
    }

    let cat_rank = |c: &str| match c {
        "proxy" => 0,
        "web" => 1,
        "container" => 2,
        "database" => 3,
        _ => 4,
    };
    let st_rank = |s: &str| match s {
        "running" => 0,
        "failed" => 1,
        _ => 2,
    };
    services.sort_by(|a, b| {
        st_rank(&a.status)
            .cmp(&st_rank(&b.status))
            .then_with(|| cat_rank(&a.category).cmp(&cat_rank(&b.category)))
            .then_with(|| a.display_name.cmp(&b.display_name))
    });

    CachedServices {
        fetched_at: Instant::now(),
        services,
        docker_installed,
        docker_containers,
        docker_images,
    }
}

fn parse_telemetry_output(
    raw: &str,
    now: Instant,
    prev: Option<PrevSample>,
) -> (ServerTelemetry, Option<PrevSample>) {
    let mut section = "";
    let mut hostname = String::new();
    let mut os_name = String::new();
    let mut uptime_secs: u64 = 0;
    let mut cpu_cores: u32 = 1;
    let mut cpu_total: u64 = 0;
    let mut cpu_idle: u64 = 0;
    let mut has_stat = false;
    let mut load_avg = [0.0f32; 3];
    let mut mem_total_kb: u64 = 0;
    let mut mem_available_kb: Option<u64> = None;
    let mut mem_free_kb: u64 = 0;
    let mut buffers_kb: u64 = 0;
    let mut cached_kb: u64 = 0;
    let mut swap_total_kb: u64 = 0;
    let mut swap_free_kb: u64 = 0;
    let mut net_rx: u64 = 0;
    let mut net_tx: u64 = 0;
    let mut disks = Vec::new();
    let mut processes = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if is_telemetry_section(trimmed) {
            section = trimmed;
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }

        match section {
            "===HOST===" if hostname.is_empty() => hostname = trimmed.to_string(),
            "===OS===" if os_name.is_empty() => os_name = trimmed.to_string(),
            "===UPTIME===" => {
                if let Some(first) = trimmed.split_whitespace().next()
                    && let Ok(secs) = first.parse::<f64>()
                {
                    uptime_secs = secs.max(0.0) as u64;
                }
            }
            "===CORES===" => {
                if let Ok(c) = trimmed.parse::<u32>() {
                    cpu_cores = c.max(1);
                }
            }
            "===STAT===" => {
                if trimmed.starts_with("cpu ") {
                    let nums: Vec<u64> = trimmed
                        .split_whitespace()
                        .skip(1)
                        .filter_map(|v| v.parse::<u64>().ok())
                        .collect();
                    if nums.len() >= 4 {
                        cpu_total = nums.iter().sum();
                        cpu_idle = nums[3] + nums.get(4).copied().unwrap_or(0);
                        has_stat = true;
                    }
                }
            }
            "===LOAD===" => {
                let parts: Vec<f32> = trimmed
                    .split_whitespace()
                    .take(3)
                    .filter_map(|v| v.parse::<f32>().ok())
                    .collect();
                if parts.len() == 3 {
                    load_avg = [parts[0], parts[1], parts[2]];
                }
            }
            "===MEM===" => {
                let mut parts = trimmed.split_whitespace();
                let key = parts.next().unwrap_or("");
                let val = parts
                    .next()
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(0);
                match key {
                    "MemTotal:" => mem_total_kb = val,
                    "MemAvailable:" => mem_available_kb = Some(val),
                    "MemFree:" => mem_free_kb = val,
                    "Buffers:" => buffers_kb = val,
                    "Cached:" => cached_kb = val,
                    "SwapTotal:" => swap_total_kb = val,
                    "SwapFree:" => swap_free_kb = val,
                    _ => {}
                }
            }
            "===NET===" => {
                if let Some((iface, rest)) = trimmed.split_once(':') {
                    let iface = iface.trim();
                    // Exclude loopback and Docker/K8s/bridge virtual veth interfaces to prevent double-counting.
                    if !is_virtual_container_iface(iface) {
                        let cols: Vec<u64> = rest
                            .split_whitespace()
                            .filter_map(|v| v.parse::<u64>().ok())
                            .collect();
                        if cols.len() >= 9 {
                            net_rx = net_rx.saturating_add(cols[0]);
                            net_tx = net_tx.saturating_add(cols[8]);
                        }
                    }
                }
            }
            "===DF===" => {
                let cols: Vec<&str> = trimmed.split_whitespace().collect();
                if cols.len() >= 6 {
                    let fs = cols[0];
                    // Preserve mount paths containing spaces (e.g. "/mnt/Backup Drive").
                    let mount = cols[5..].join(" ");
                    if fs.starts_with('/') || fs.contains(':') {
                        let total_kb = cols[1].parse::<u64>().unwrap_or(0);
                        let used_kb = cols[2].parse::<u64>().unwrap_or(0);
                        if total_kb > 0 {
                            let pct = ((used_kb as f64 / total_kb as f64) * 100.0) as f32;
                            disks.push(DiskUsage {
                                filesystem: fs.to_string(),
                                mount_point: mount,
                                used_kb,
                                total_kb,
                                used_percent: pct.clamp(0.0, 100.0),
                            });
                        }
                    }
                }
            }
            "===PS===" => {
                let tokens: Vec<&str> = trimmed.split_whitespace().collect();
                if tokens.len() >= 7
                    && let Ok(pid_val) = tokens[0].parse::<u32>()
                {
                    let user = tokens[1].to_string();
                    let cpu = tokens[2].parse::<f32>().unwrap_or(0.0);
                    let mem = tokens[3].parse::<f32>().unwrap_or(0.0);
                    let rss = tokens[4].parse::<u64>().unwrap_or(0);
                    let state = tokens[5].to_string();
                    let command = tokens[6..].join(" ");
                    processes.push(ProcessInfo {
                        pid: pid_val,
                        user,
                        cpu_percent: cpu,
                        mem_percent: mem,
                        rss_kb: rss,
                        state,
                        command,
                    });
                }
            }
            _ => {}
        }
    }

    let cpu_percent = if let (true, Some(p)) = (has_stat, prev) {
        let dt = cpu_total.saturating_sub(p.cpu_total);
        let di = cpu_idle.saturating_sub(p.cpu_idle);
        if dt > 0 {
            (((dt.saturating_sub(di)) as f64 / dt as f64) * 100.0) as f32
        } else {
            0.0
        }
    } else {
        let sum_proc_cpu: f32 = processes.iter().map(|p| p.cpu_percent).sum();
        (sum_proc_cpu / cpu_cores as f32).clamp(0.0, 100.0)
    };

    let (net_rx_bps, net_tx_bps) = if let Some(p) = prev {
        let elapsed = now.duration_since(p.at).as_secs_f64().max(0.1);
        let rx = (net_rx.saturating_sub(p.net_rx) as f64 / elapsed) as u64;
        let tx = (net_tx.saturating_sub(p.net_tx) as f64 / elapsed) as u64;
        (rx, tx)
    } else {
        (0, 0)
    };

    let has_mem_usage_data =
        mem_available_kb.is_some() || mem_free_kb > 0 || buffers_kb > 0 || cached_kb > 0;
    let (mem_used_kb, mem_percent) = if mem_total_kb > 0 && has_mem_usage_data {
        let avail = mem_available_kb.unwrap_or_else(|| {
            mem_free_kb
                .saturating_add(buffers_kb)
                .saturating_add(cached_kb)
        });
        let used = mem_total_kb.saturating_sub(avail);
        (used, ((used as f64 / mem_total_kb as f64) * 100.0) as f32)
    } else {
        (0, 0.0)
    };
    let swap_used_kb = swap_total_kb.saturating_sub(swap_free_kb);

    let mut seen_fs = BTreeSet::new();
    let mut disk_total_kb = 0u64;
    let mut disk_used_kb = 0u64;
    for d in &disks {
        if seen_fs.insert(d.filesystem.clone()) {
            disk_total_kb = disk_total_kb.saturating_add(d.total_kb);
            disk_used_kb = disk_used_kb.saturating_add(d.used_kb);
        }
    }

    let next_sample = if has_stat {
        Some(PrevSample {
            at: now,
            cpu_total,
            cpu_idle,
            net_rx,
            net_tx,
        })
    } else {
        None
    };

    let telemetry = ServerTelemetry {
        timestamp_ms: Utc::now().timestamp_millis(),
        hostname,
        os_name,
        kernel_version: String::new(),
        arch: String::new(),
        cpu_model: String::new(),
        virt_type: String::new(),
        public_ip: String::new(),
        geo_status: Default::default(),
        geo_local: false,
        private_ip: String::new(),
        geo_country: String::new(),
        geo_country_code: String::new(),
        geo_region: String::new(),
        geo_city: String::new(),
        geo_isp: String::new(),
        nic_name: String::new(),
        link_speed_mbps: None,
        net_rx_total_bytes: net_rx,
        net_tx_total_bytes: net_tx,
        disk_total_kb,
        disk_used_kb,
        uptime_secs,
        cpu_cores,
        cpu_percent: cpu_percent.clamp(0.0, 100.0),
        load_avg,
        mem_used_kb,
        mem_total_kb,
        mem_percent: mem_percent.clamp(0.0, 100.0),
        swap_used_kb,
        swap_total_kb,
        net_rx_bytes_per_sec: net_rx_bps,
        net_tx_bytes_per_sec: net_tx_bps,
        disks,
        processes,
        services: Vec::new(),
        docker_installed: false,
        docker_containers: Vec::new(),
        docker_images: Vec::new(),
    };

    (telemetry, next_sample)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_linux_proc_telemetry_filters_virtual_nics_and_preserves_mount_spaces() {
        let sample_1 = r#"
===HOST===
prod-edge-01
===OS===
Ubuntu 24.04.2 LTS
===UPTIME===
365432.50 980000.00
===CORES===
4
===STAT===
cpu  1000 100 500 8000 400 0 0 0 0 0
===LOAD===
0.42 0.35 0.28 1/240 1234
===MEM===
MemTotal:       16384000 kB
MemFree:         2000000 kB
MemAvailable:    8192000 kB
SwapTotal:       2097152 kB
SwapFree:        1048576 kB
===NET===
  lo: 100 0 0 0 0 0 0 0 100 0 0 0 0 0 0 0
  docker0: 999999 0 0 0 0 0 0 0 999999 0 0 0 0 0 0 0
  veth4a1b2c: 888888 0 0 0 0 0 0 0 888888 0 0 0 0 0 0 0
  eth0: 100000 10 0 0 0 0 0 0 50000 10 0 0 0 0 0 0
===DF===
/dev/nvme0n1p1 100000000 40000000 60000000 40% /
/dev/sdb1 50000000 10000000 40000000 20% /mnt/Backup Drive
tmpfs 8000000 1000 7999000 1% /run
===PS===
  1024 root     12.5  3.2 524288 Ssl  /usr/bin/dockerd -H fd:// ===FAKE===
  2048 postgres  4.0  8.1 1310720 Ss  postgres: main cluster
"#;

        let t0 = Instant::now();
        let (tel1, prev) = parse_telemetry_output(sample_1, t0, None);
        assert_eq!(tel1.hostname, "prod-edge-01");
        assert_eq!(tel1.os_name, "Ubuntu 24.04.2 LTS");
        assert_eq!(tel1.cpu_cores, 4);
        assert_eq!(tel1.uptime_secs, 365432);
        // Virtual docker0 and veth interfaces excluded!
        assert_eq!(tel1.net_rx_total_bytes, 100_000);
        assert_eq!(tel1.net_tx_total_bytes, 50_000);
        assert!((tel1.mem_percent - 50.0).abs() < 0.1);
        assert_eq!(tel1.disks.len(), 2);
        assert_eq!(tel1.disks[1].mount_point, "/mnt/Backup Drive");
        assert_eq!(tel1.processes.len(), 2);

        let sample_2 = sample_1
            .replace("cpu  1000 100 500 8000 400", "cpu  1250 100 650 8600 400")
            .replace(
                "eth0: 100000 10 0 0 0 0 0 0 50000",
                "eth0: 300000 10 0 0 0 0 0 0 150000",
            );

        let t1 = t0 + Duration::from_secs(2);
        let (tel2, _) = parse_telemetry_output(&sample_2, t1, prev);
        assert!(
            (tel2.cpu_percent - 40.0).abs() < 0.2,
            "got {}",
            tel2.cpu_percent
        );
        assert_eq!(tel2.net_rx_bytes_per_sec, 100_000);
        assert_eq!(tel2.net_tx_bytes_per_sec, 50_000);
    }

    #[test]
    fn parses_meta_and_services_docker() {
        let meta_raw = r#"
===KERNEL===
6.1.0-54-cloud-amd64
===ARCH===
x86_64
===CPUMODEL===
AMD EPYC 7R13 Processor
===VIRT===
kvm
===PRIVIP===
172.31.12.4
===NIC===
ens5
===SPEED===
10000Mb/s
"#;
        let meta = parse_meta_output(meta_raw);
        assert_eq!(meta.kernel_version, "6.1.0-54-cloud-amd64");
        assert_eq!(meta.arch, "x86_64");
        assert_eq!(meta.virt_type, "KVM");
        assert_eq!(meta.nic_name, "ens5");
        assert_eq!(meta.link_speed_mbps, Some(10000));

        let svc_raw = concat!(
            "===ALLPS===\n",
            "  501 42000 xray /usr/local/bin/xray run -c /etc/xray/config.json\n",
            "  612 18000 nginx nginx: master process /usr/sbin/nginx\n",
            "  801 92000 dockerd /usr/bin/dockerd -H fd://\n",
            "===PORTS===\n",
            "tcp LISTEN 0 4096 0.0.0.0:443 0.0.0.0:* users:((\"xray\",pid=501,fd=8))\n",
            "tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:((\"nginx\",pid=612,fd=6))\n",
            "===SYSTEMD===\n",
            "redis-server.service loaded inactive dead Advanced key-value store\n",
            "===WG===\n",
            "4: wg0: <POINTOPOINT,NOARP,UP,LOWER_UP> mtu 1420\n",
            "===DOCKER_OK===\n",
            "===DOCKER_PS===\n",
            "a1b2c3d4\tnginx-edge\tnginx:1.27-alpine\trunning\tUp 14 days\t0.0.0.0:80->80/tcp\n",
            "===DOCKER_IMG===\n",
            "nginx\t1.27-alpine\t9f8e7d6c\t43.2MB\n",
        );

        let svcs = parse_services_output(svc_raw);
        assert!(svcs.docker_installed);
        assert_eq!(svcs.docker_containers.len(), 1);
        assert_eq!(svcs.docker_containers[0].name, "nginx-edge");
        assert_eq!(svcs.docker_images.len(), 1);
        assert_eq!(svcs.docker_images[0].size, "43.2MB");

        let xray = svcs
            .services
            .iter()
            .find(|s| s.name == "xray")
            .expect("xray");
        assert_eq!(xray.status, "running");
        assert_eq!(xray.category, "proxy");
        assert_eq!(xray.ports, vec![443]);

        let wg = svcs
            .services
            .iter()
            .find(|s| s.name == "wireguard")
            .expect("wireguard");
        assert_eq!(wg.status, "running");

        let nginx = svcs
            .services
            .iter()
            .find(|s| s.name == "nginx")
            .expect("nginx");
        assert_eq!(nginx.ports, vec![80]);

        let redis = svcs
            .services
            .iter()
            .find(|s| s.name == "redis")
            .expect("redis");
        assert_eq!(redis.status, "stopped");
    }

    #[test]
    fn ignores_editor_arguments_and_parses_multi_worker_ss_ports() {
        let svc_raw = concat!(
            "===ALLPS===\n",
            "  101 12000 vim vim /etc/nginx/nginx.conf\n",
            "  202 8000 grep grep --color=auto redis-server\n",
            "  612 18000 nginx nginx: master process /usr/sbin/nginx\n",
            "  613 19000 nginx nginx: worker process\n",
            "===PORTS===\n",
            "tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:((\"nginx\",pid=612,fd=6),(\"nginx\",pid=613,fd=6))\n",
            "tcp LISTEN 0 511 [::]:443 [::]:* users:((\"nginx\",pid=612,fd=7),(\"nginx\",pid=613,fd=7))\n",
            "tcp 0 0 0.0.0.0:8080 0.0.0.0:* LISTEN 612/nginx: master\n",
            "===SYSTEMD===\n",
            "===WG===\n",
        );

        let svcs = parse_services_output(svc_raw);
        // `grep redis-server` must NOT be detected as running redis!
        assert!(
            svcs.services.iter().all(|s| s.name != "redis"),
            "grep argument must not falsely detect redis"
        );
        // Multi-worker ss socket AND netstat spaced program name must attach ports 80, 443, and 8080 to nginx
        let nginx = svcs
            .services
            .iter()
            .find(|s| s.name == "nginx")
            .expect("nginx running");
        assert_eq!(nginx.status, "running");
        assert_eq!(nginx.ports, vec![80, 443, 8080]);

        // Also verify editing nginx.conf alone without nginx process doesn't trigger nginx
        let only_vim = concat!(
            "===ALLPS===\n",
            "  101 12000 vim vim /etc/nginx/nginx.conf\n",
            "===PORTS===\n",
            "===SYSTEMD===\n",
            "===WG===\n",
        );
        let svcs2 = parse_services_output(only_vim);
        assert!(
            svcs2.services.iter().all(|s| s.name != "nginx"),
            "vim /etc/nginx/nginx.conf must not falsely detect nginx"
        );
    }
}
