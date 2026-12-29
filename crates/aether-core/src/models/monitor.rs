use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsage {
    pub filesystem: String,
    pub mount_point: String,
    pub used_kb: u64,
    pub total_kb: u64,
    pub used_percent: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub user: String,
    pub cpu_percent: f32,
    pub mem_percent: f32,
    pub rss_kb: u64,
    pub state: String,
    pub command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ServiceStatus {
    pub name: String,
    pub display_name: String,
    /// "proxy" | "web" | "container" | "database" | "system"
    pub category: String,
    /// "running" | "stopped" | "failed"
    pub status: String,
    pub ports: Vec<u16>,
    pub memory_kb: u64,
    pub pids: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DockerContainerInfo {
    pub id: String,
    pub name: String,
    pub image: String,
    pub state: String,
    pub status: String,
    pub ports: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DockerImageInfo {
    pub repository: String,
    pub tag: String,
    pub id: String,
    pub size: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum GeoStatus {
    #[default]
    Offline,
    Pending,
    Online,
    MissingTool,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerTelemetry {
    pub timestamp_ms: i64,
    pub hostname: String,
    pub os_name: String,
    pub kernel_version: String,
    pub arch: String,
    pub cpu_model: String,
    pub virt_type: String,
    pub public_ip: String,
    pub private_ip: String,
    #[serde(default)]
    pub geo_status: GeoStatus,
    #[serde(default)]
    pub geo_local: bool,
    pub geo_country: String,
    pub geo_country_code: String,
    pub geo_region: String,
    pub geo_city: String,
    pub geo_isp: String,
    pub nic_name: String,
    /// Interface link speed in Mbps (e.g. 1000, 10000); None when virtual NIC hides speed (-1)
    pub link_speed_mbps: Option<u32>,
    pub net_rx_total_bytes: u64,
    pub net_tx_total_bytes: u64,
    pub disk_total_kb: u64,
    pub disk_used_kb: u64,
    pub uptime_secs: u64,
    pub cpu_cores: u32,
    pub cpu_percent: f32,
    pub load_avg: [f32; 3],
    pub mem_used_kb: u64,
    pub mem_total_kb: u64,
    pub mem_percent: f32,
    pub swap_used_kb: u64,
    pub swap_total_kb: u64,
    pub net_rx_bytes_per_sec: u64,
    pub net_tx_bytes_per_sec: u64,
    pub disks: Vec<DiskUsage>,
    pub processes: Vec<ProcessInfo>,
    pub services: Vec<ServiceStatus>,
    pub docker_installed: bool,
    pub docker_containers: Vec<DockerContainerInfo>,
    pub docker_images: Vec<DockerImageInfo>,
}
