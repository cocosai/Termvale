use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TunnelDirection {
    /// Local port forwarding (`ssh -L bind_host:bind_port:target_host:target_port`)
    Local,
    /// Remote port forwarding (`ssh -R bind_host:bind_port:target_host:target_port`)
    Remote,
    /// Dynamic SOCKS5 proxy (`ssh -D bind_host:bind_port`)
    Dynamic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelCreateRequest {
    pub session_id: String,
    pub direction: TunnelDirection,
    #[serde(default = "default_bind_host")]
    pub bind_host: String,
    pub bind_port: u16,
    #[serde(default)]
    pub target_host: String,
    #[serde(default)]
    pub target_port: u16,
    #[serde(default)]
    pub label: String,
}

fn default_bind_host() -> String {
    "127.0.0.1".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelInfo {
    pub id: String,
    pub session_id: String,
    pub label: String,
    pub direction: TunnelDirection,
    pub bind_host: String,
    pub bind_port: u16,
    pub target_host: String,
    pub target_port: u16,
    pub active_connections: u64,
    pub bytes_forwarded: u64,
    pub created_at: String,
}
