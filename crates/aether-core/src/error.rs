use serde::Serialize;
use serde::ser::SerializeStruct;
use thiserror::Error;

pub type CoreResult<T> = Result<T, CoreError>;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Crypto error: {0}")]
    Crypto(String),

    #[error("SSH error: {0}")]
    Ssh(String),

    #[error("SFTP error: {0}")]
    Sftp(String),

    #[error("Key error: {0}")]
    Key(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Authentication failed: {0}")]
    AuthFailed(String),

    #[error("Connection timed out: {0}")]
    Timeout(String),

    #[error("Unknown host key for {host} ({algorithm}): {fingerprint}")]
    HostKeyUnknown {
        host: String,
        algorithm: String,
        fingerprint: String,
    },

    #[error("Host key mismatch for {host} ({algorithm}): expected {expected}, got {actual}")]
    HostKeyMismatch {
        host: String,
        algorithm: String,
        expected: String,
        actual: String,
    },

    #[error("Transfer cancelled")]
    Cancelled,
}

impl CoreError {
    pub fn code(&self) -> &'static str {
        match self {
            CoreError::Io(_) => "IO_ERROR",
            CoreError::Serde(_) => "SERDE_ERROR",
            CoreError::Crypto(_) => "CRYPTO_ERROR",
            CoreError::Ssh(_) => "SSH_ERROR",
            CoreError::Sftp(_) => "SFTP_ERROR",
            CoreError::Key(_) => "KEY_ERROR",
            CoreError::NotFound(_) => "NOT_FOUND",
            CoreError::InvalidInput(_) => "INVALID_INPUT",
            CoreError::Timeout(_) => "TIMEOUT",
            CoreError::HostKeyUnknown { .. } => "HOST_KEY_UNKNOWN",
            CoreError::HostKeyMismatch { .. } => "HOST_KEY_MISMATCH",
            CoreError::Cancelled => "CANCELLED",
            CoreError::AuthFailed(detail) => {
                if detail == "USERNAME_REQUIRED" {
                    "USERNAME_REQUIRED"
                } else if detail == "PASSWORD_REQUIRED" {
                    "PASSWORD_REQUIRED"
                } else if detail == "PASSWORD_REJECTED" {
                    "PASSWORD_REJECTED"
                } else if detail == "KEY_REQUIRED" {
                    "KEY_REQUIRED"
                } else if detail == "KEY_REJECTED" {
                    "KEY_REJECTED"
                } else if detail == "NO_LOCAL_KEY" {
                    "NO_LOCAL_KEY"
                } else if detail == "LOCAL_KEY_REJECTED" {
                    "LOCAL_KEY_REJECTED"
                } else if detail.starts_with("PASSPHRASE_REQUIRED:") {
                    "PASSPHRASE_REQUIRED"
                } else if detail.starts_with("OTP_REQUIRED:") {
                    "OTP_REQUIRED"
                } else {
                    "AUTH_FAILED"
                }
            }
        }
    }

    pub fn meta(&self) -> Option<serde_json::Value> {
        match self {
            CoreError::HostKeyUnknown {
                host,
                algorithm,
                fingerprint,
            } => Some(serde_json::json!({
                "host": host,
                "algorithm": algorithm,
                "fingerprint": fingerprint,
            })),
            CoreError::HostKeyMismatch {
                host,
                algorithm,
                expected,
                actual,
            } => Some(serde_json::json!({
                "host": host,
                "algorithm": algorithm,
                "expected": expected,
                "actual": actual,
            })),
            CoreError::AuthFailed(detail) => {
                if let Some(path) = detail.strip_prefix("PASSPHRASE_REQUIRED:") {
                    Some(serde_json::json!({ "keyPath": path }))
                } else {
                    detail
                        .strip_prefix("OTP_REQUIRED:")
                        .map(|prompt| serde_json::json!({ "prompt": prompt }))
                }
            }
            _ => None,
        }
    }
}

impl Serialize for CoreError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let meta = self.meta();
        let field_count = if meta.is_some() { 3 } else { 2 };
        let mut st = serializer.serialize_struct("CoreError", field_count)?;
        st.serialize_field("code", self.code())?;
        st.serialize_field("message", &self.to_string())?;
        if let Some(m) = meta {
            st.serialize_field("meta", &m)?;
        }
        st.end()
    }
}
