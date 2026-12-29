use base64::{Engine, engine::general_purpose::STANDARD as B64};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthType {
    Password,
    Key,
    /// Uses local machine ~/.ssh/config IdentityFile & ~/.ssh/id_* keys automatically.
    LocalSsh,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ProxyType {
    #[default]
    None,
    JumpHost,
    Socks5,
    Http,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ProxyConfig {
    pub proxy_type: ProxyType,
    /// Saved host ID when `proxy_type == JumpHost`.
    pub jump_host_id: Option<String>,
    /// Proxy server host when `proxy_type == Socks5 | Http`.
    pub host: Option<String>,
    /// Proxy server port when `proxy_type == Socks5 | Http`.
    pub port: Option<u16>,
    /// Optional proxy auth username.
    pub username: Option<String>,
    /// Stored encrypted proxy password (never returned in HostProfile).
    pub encrypted_password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ProxyConfigView {
    pub proxy_type: ProxyType,
    pub jump_host_id: Option<String>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub username: Option<String>,
    pub has_password: bool,
}

impl From<&ProxyConfig> for ProxyConfigView {
    fn from(p: &ProxyConfig) -> Self {
        Self {
            proxy_type: p.proxy_type,
            jump_host_id: p.jump_host_id.clone(),
            host: p.host.clone(),
            port: p.port,
            username: p.username.clone(),
            has_password: p.encrypted_password.is_some(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ProxyConfigInput {
    pub proxy_type: ProxyType,
    pub jump_host_id: Option<String>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub clear_password: bool,
}

/// Internal persisted record (password is stored AES-256-GCM encrypted).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredHost {
    pub id: String,
    pub name: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    pub encrypted_password: Option<String>,
    pub key_id: Option<String>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub proxy: ProxyConfig,
    pub group: String,
    pub tags: Vec<String>,
    pub color: String,
    pub keepalive_secs: u64,
    pub notes: String,
    #[serde(default)]
    pub detected_os: Option<String>,
    pub last_connected_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Public DTO returned to UI — never exposes encrypted or plaintext passwords.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostProfile {
    pub id: String,
    pub name: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    pub has_password: bool,
    pub key_id: Option<String>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub proxy: ProxyConfigView,
    pub group: String,
    pub tags: Vec<String>,
    pub color: String,
    pub keepalive_secs: u64,
    pub notes: String,
    #[serde(default)]
    pub detected_os: Option<String>,
    pub last_connected_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl From<&StoredHost> for HostProfile {
    fn from(h: &StoredHost) -> Self {
        Self {
            id: h.id.clone(),
            name: h.name.clone(),
            hostname: h.hostname.clone(),
            port: h.port,
            username: h.username.clone(),
            auth_type: h.auth_type,
            has_password: h.encrypted_password.is_some(),
            key_id: h.key_id.clone(),
            identity_file: h.identity_file.clone(),
            proxy: ProxyConfigView::from(&h.proxy),
            group: h.group.clone(),
            tags: h.tags.clone(),
            color: h.color.clone(),
            keepalive_secs: h.keepalive_secs,
            notes: h.notes.clone(),
            detected_os: h.detected_os.clone(),
            last_connected_at: h.last_connected_at.clone(),
            created_at: h.created_at.clone(),
            updated_at: h.updated_at.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostUpsertRequest {
    pub id: Option<String>,
    pub name: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    pub password: Option<String>,
    #[serde(default)]
    pub clear_password: bool,
    pub key_id: Option<String>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub proxy: Option<ProxyConfigInput>,
    pub group: String,
    pub tags: Vec<String>,
    pub color: String,
    pub keepalive_secs: u64,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectRequest {
    pub host_id: Option<String>,
    pub hostname: Option<String>,
    pub port: Option<u16>,
    pub username: Option<String>,
    pub auth_type: Option<AuthType>,
    pub password: Option<String>,
    pub key_id: Option<String>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub key_passphrase: Option<String>,
    #[serde(default)]
    pub proxy: Option<ProxyConfigInput>,
    /// Explicit host key SHA256 fingerprint trusted by the user for this connection.
    #[serde(default)]
    pub trust_host_key: Option<String>,
    /// Whether to replace a previously stored mismatched host key with `trust_host_key`.
    #[serde(default)]
    pub replace_host_key: bool,
    /// Optional 2FA / OTP answer when server requests keyboard-interactive challenge.
    #[serde(default)]
    pub otp_code: Option<String>,
    pub keepalive_secs: Option<u64>,
    pub cols: u32,
    pub rows: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub session_id: String,
    pub host_id: Option<String>,
    pub label: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub connected_at: String,
}

mod b64_bytes {
    use super::*;

    pub fn serialize<S>(bytes: &Vec<u8>, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(&B64.encode(bytes))
    }

    pub fn deserialize<'de, D>(deserializer: D) -> Result<Vec<u8>, D::Error>
    where
        D: Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        B64.decode(s).map_err(serde::de::Error::custom)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum SessionStreamEvent {
    /// Terminal bytes serialized as compact Base64 over IPC (~3.5x smaller than JSON byte arrays).
    #[serde(with = "b64_bytes")]
    Data(Vec<u8>),
    Closed {
        reason: String,
    },
    Error {
        message: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportHostCandidate {
    pub name: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    /// Kept server-side inside pending import batch; redacted (`None`) when sent to UI preview.
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub has_password: bool,
    pub identity_file: Option<String>,
    pub group: String,
    pub tags: Vec<String>,
    pub notes: String,
    pub source: String,
    pub already_exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreviewResult {
    #[serde(default)]
    pub batch_id: String,
    pub source_id: String,
    pub candidates: Vec<ImportHostCandidate>,
    pub warnings: Vec<String>,
}
