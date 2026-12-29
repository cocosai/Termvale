use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KeyAlgorithm {
    Ed25519,
    EcdsaP256,
    EcdsaP384,
    EcdsaP521,
    Rsa2048,
    Rsa4096,
    Other,
}

/// Persisted SSH key entry with private key & optional passphrase encrypted in Vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSshKey {
    pub id: String,
    pub name: String,
    pub algorithm: KeyAlgorithm,
    pub public_key: String,
    pub fingerprint: String,
    pub comment: String,
    pub encrypted_private_key: String,
    pub encrypted_passphrase: Option<String>,
    pub created_at: String,
}

/// Public DTO safe for UI display.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyMeta {
    pub id: String,
    pub name: String,
    pub algorithm: KeyAlgorithm,
    pub public_key: String,
    pub fingerprint: String,
    pub comment: String,
    pub has_passphrase: bool,
    pub created_at: String,
}

impl From<&StoredSshKey> for SshKeyMeta {
    fn from(k: &StoredSshKey) -> Self {
        Self {
            id: k.id.clone(),
            name: k.name.clone(),
            algorithm: k.algorithm,
            public_key: k.public_key.clone(),
            fingerprint: k.fingerprint.clone(),
            comment: k.comment.clone(),
            has_passphrase: k.encrypted_passphrase.is_some(),
            created_at: k.created_at.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyGenerateRequest {
    pub name: String,
    pub algorithm: KeyAlgorithm,
    pub passphrase: Option<String>,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyImportRequest {
    pub name: String,
    pub private_key_pem: String,
    pub passphrase: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KeyUpdateMode {
    MetadataOnly,
    Regenerate,
    ReplacePem,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyUpdateRequest {
    pub id: String,
    pub name: String,
    pub comment: Option<String>,
    pub mode: KeyUpdateMode,
    pub algorithm: Option<KeyAlgorithm>,
    pub private_key_pem: Option<String>,
    pub file_path: Option<String>,
    pub passphrase: Option<String>,
    #[serde(default)]
    pub update_passphrase: bool,
}

/// Discovered local machine SSH private key (from ~/.ssh/id_* or ~/.ssh/config IdentityFile).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalKeyCandidate {
    pub name: String,
    pub path: String,
    pub algorithm: String,
    pub encrypted: bool,
    pub has_pub_file: bool,
}
