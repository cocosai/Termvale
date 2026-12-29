use crate::crypto::SecretVault;
use crate::error::{CoreError, CoreResult};
use crate::models::{
    KeyAlgorithm, KeyGenerateRequest, KeyImportRequest, KeyUpdateMode, KeyUpdateRequest,
    LocalKeyCandidate, StoredSshKey,
};
use chrono::Utc;
use russh::keys::ssh_key::{
    self, Algorithm, EcdsaCurve, HashAlg, LineEnding, PrivateKey, private::RsaKeypair,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zeroize::Zeroizing;

pub const MAX_KEY_FILE_BYTES: u64 = 256 * 1024;

pub struct KeyManager;

impl KeyManager {
    /// Generates a new SSH keypair (Ed25519 / ECDSA P-256 / P-384 / RSA-2048 / RSA-4096)
    /// and encrypts private material into the SecretVault.
    pub fn generate(req: KeyGenerateRequest, vault: &SecretVault) -> CoreResult<StoredSshKey> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(CoreError::InvalidInput("Key name cannot be empty".into()));
        }

        let mut rng = rand::rng();
        let mut private_key = match req.algorithm {
            KeyAlgorithm::Ed25519 | KeyAlgorithm::Other => {
                PrivateKey::random(&mut rng, Algorithm::Ed25519)
                    .map_err(|e| CoreError::Key(format!("Ed25519 generation failed: {e}")))?
            }
            KeyAlgorithm::EcdsaP256 => PrivateKey::random(
                &mut rng,
                Algorithm::Ecdsa {
                    curve: EcdsaCurve::NistP256,
                },
            )
            .map_err(|e| CoreError::Key(format!("ECDSA P-256 generation failed: {e}")))?,
            KeyAlgorithm::EcdsaP384 => PrivateKey::random(
                &mut rng,
                Algorithm::Ecdsa {
                    curve: EcdsaCurve::NistP384,
                },
            )
            .map_err(|e| CoreError::Key(format!("ECDSA P-384 generation failed: {e}")))?,
            KeyAlgorithm::EcdsaP521 => PrivateKey::random(
                &mut rng,
                Algorithm::Ecdsa {
                    curve: EcdsaCurve::NistP521,
                },
            )
            .map_err(|e| CoreError::Key(format!("ECDSA P-521 generation failed: {e}")))?,
            KeyAlgorithm::Rsa2048 => {
                let kp = RsaKeypair::random(&mut rng, 2048)
                    .map_err(|e| CoreError::Key(format!("RSA-2048 generation failed: {e}")))?;
                PrivateKey::from(kp)
            }
            KeyAlgorithm::Rsa4096 => {
                let kp = RsaKeypair::random(&mut rng, 4096)
                    .map_err(|e| CoreError::Key(format!("RSA-4096 generation failed: {e}")))?;
                PrivateKey::from(kp)
            }
        };

        let comment = req
            .comment
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("aetherterm")
            .to_string();
        private_key.set_comment(comment.clone());

        let public_key = private_key
            .public_key()
            .to_openssh()
            .map_err(|e| CoreError::Key(format!("public key export failed: {e}")))?;
        let fingerprint = private_key.fingerprint(HashAlg::Sha256).to_string();

        let passphrase = req
            .passphrase
            .as_deref()
            .filter(|p| !p.is_empty())
            .map(|p| Zeroizing::new(p.to_string()));

        let algorithm = detect_algorithm(&private_key);
        let key_to_encode = if let Some(ref pass) = passphrase {
            private_key
                .encrypt(&mut rng, pass.as_bytes())
                .map_err(|e| CoreError::Key(format!("key passphrase encryption failed: {e}")))?
        } else {
            private_key
        };

        let pem = key_to_encode
            .to_openssh(LineEnding::LF)
            .map_err(|e| CoreError::Key(format!("OpenSSH PEM encoding failed: {e}")))?;

        let encrypted_private_key = vault.encrypt_str(pem.as_str())?;
        let encrypted_passphrase = match passphrase {
            Some(ref p) => Some(vault.encrypt_str(p.as_str())?),
            None => None,
        };

        Ok(StoredSshKey {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            algorithm,
            public_key,
            fingerprint,
            comment,
            encrypted_private_key,
            encrypted_passphrase,
            created_at: Utc::now().to_rfc3339(),
        })
    }

    /// Reads a key file with a strict size limit (<= 256 KB) to prevent OOM.
    pub fn read_key_file_bounded(path: &Path) -> CoreResult<Zeroizing<String>> {
        let meta = fs::metadata(path)?;
        if meta.len() > MAX_KEY_FILE_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "Private key file exceeds maximum size ({} KB)",
                MAX_KEY_FILE_BYTES / 1024
            )));
        }
        Ok(Zeroizing::new(fs::read_to_string(path)?))
    }

    /// Imports an existing OpenSSH, PEM, PKCS#8, or PuTTY PPK private key.
    pub fn import(req: KeyImportRequest, vault: &SecretVault) -> CoreResult<StoredSshKey> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(CoreError::InvalidInput("Key name cannot be empty".into()));
        }
        let pem = req.private_key_pem.trim();
        if pem.is_empty() {
            return Err(CoreError::InvalidInput(
                "Private key content cannot be empty".into(),
            ));
        }

        let passphrase = req.passphrase.as_deref().filter(|p| !p.is_empty());
        let decoded = russh::keys::decode_secret_key(pem, passphrase)
            .map_err(|e| CoreError::Key(format!("failed to parse private key: {e}")))?;

        let algorithm = detect_algorithm(&decoded);
        let public_key = decoded
            .public_key()
            .to_openssh()
            .map_err(|e| CoreError::Key(format!("public key export failed: {e}")))?;
        let fingerprint = decoded.fingerprint(HashAlg::Sha256).to_string();
        let comment = decoded.comment().to_string();

        let encrypted_private_key = vault.encrypt_str(pem)?;
        let encrypted_passphrase = match passphrase {
            Some(p) => Some(vault.encrypt_str(p)?),
            None => None,
        };

        Ok(StoredSshKey {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            algorithm,
            public_key,
            fingerprint,
            comment,
            encrypted_private_key,
            encrypted_passphrase,
            created_at: Utc::now().to_rfc3339(),
        })
    }

    /// Decrypts a stored SSH key into a ready-to-authenticate `russh::keys::PrivateKey`,
    /// automatically zeroizing temporary decrypted PEM & passphrase memory on drop.
    pub fn unlock(stored: &StoredSshKey, vault: &SecretVault) -> CoreResult<PrivateKey> {
        let pem = vault.decrypt_zeroizing(&stored.encrypted_private_key)?;
        let passphrase = match stored.encrypted_passphrase {
            Some(ref enc) => Some(vault.decrypt_zeroizing(enc)?),
            None => None,
        };
        russh::keys::decode_secret_key(pem.as_str(), passphrase.as_deref().map(String::as_str))
            .map_err(|e| CoreError::Key(format!("failed to unlock key '{}': {e}", stored.name)))
    }

    /// Updates an existing stored SSH key in-place (preserving its `id` so linked hosts stay intact).
    pub fn update(
        existing: &StoredSshKey,
        req: KeyUpdateRequest,
        vault: &SecretVault,
    ) -> CoreResult<StoredSshKey> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(CoreError::InvalidInput("Key name cannot be empty".into()));
        }

        match req.mode {
            KeyUpdateMode::MetadataOnly => {
                let mut updated = existing.clone();
                updated.name = name.to_string();

                let next_comment = req
                    .comment
                    .as_deref()
                    .map(str::trim)
                    .map(str::to_string)
                    .unwrap_or_else(|| existing.comment.clone());

                if req.update_passphrase || next_comment != existing.comment {
                    let mut unlocked = Self::unlock(existing, vault)?;
                    unlocked.set_comment(next_comment.clone());
                    updated.comment = next_comment;
                    updated.public_key = unlocked
                        .public_key()
                        .to_openssh()
                        .map_err(|e| CoreError::Key(format!("public key export failed: {e}")))?;

                    let new_pass = if req.update_passphrase {
                        req.passphrase
                            .as_deref()
                            .filter(|p| !p.is_empty())
                            .map(|p| Zeroizing::new(p.to_string()))
                    } else {
                        match existing.encrypted_passphrase {
                            Some(ref enc) => Some(vault.decrypt_zeroizing(enc)?),
                            None => None,
                        }
                    };

                    let mut rng = rand::rng();
                    let encoded = if let Some(ref p) = new_pass {
                        unlocked.encrypt(&mut rng, p.as_bytes()).map_err(|e| {
                            CoreError::Key(format!("key passphrase encryption failed: {e}"))
                        })?
                    } else {
                        unlocked
                    };

                    let pem = encoded
                        .to_openssh(LineEnding::LF)
                        .map_err(|e| CoreError::Key(format!("OpenSSH PEM encoding failed: {e}")))?;

                    updated.encrypted_private_key = vault.encrypt_str(pem.as_str())?;
                    updated.encrypted_passphrase = match new_pass {
                        Some(ref p) => Some(vault.encrypt_str(p.as_str())?),
                        None => None,
                    };
                }

                Ok(updated)
            }
            KeyUpdateMode::Regenerate => {
                let alg = req.algorithm.unwrap_or(existing.algorithm);
                let mut regenerated = Self::generate(
                    KeyGenerateRequest {
                        name: name.to_string(),
                        algorithm: alg,
                        passphrase: req.passphrase,
                        comment: req.comment.or_else(|| Some(existing.comment.clone())),
                    },
                    vault,
                )?;
                regenerated.id = existing.id.clone();
                regenerated.created_at = existing.created_at.clone();
                Ok(regenerated)
            }
            KeyUpdateMode::ReplacePem => {
                let pem = if let Some(raw) = req
                    .private_key_pem
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Zeroizing::new(raw.to_string())
                } else if let Some(fp) = req
                    .file_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Self::read_key_file_bounded(Path::new(fp))?
                } else {
                    return Err(CoreError::InvalidInput(
                        "Please provide a private key file or PEM content".into(),
                    ));
                };

                let passphrase = req.passphrase.as_deref().filter(|p| !p.is_empty());
                let mut decoded = russh::keys::decode_secret_key(pem.as_str(), passphrase)
                    .map_err(|e| CoreError::Key(format!("failed to parse private key: {e}")))?;

                // Keep comment, public key, and stored PEM strictly synchronized.
                let final_pem = if let Some(c) = req
                    .comment
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    decoded.set_comment(c.to_string());
                    let mut rng = rand::rng();
                    let encoded = if let Some(p) = passphrase {
                        decoded
                            .encrypt(&mut rng, p.as_bytes())
                            .map_err(|e| CoreError::Key(format!("key re-encryption failed: {e}")))?
                    } else {
                        decoded.clone()
                    };
                    let re_pem = encoded
                        .to_openssh(LineEnding::LF)
                        .map_err(|e| CoreError::Key(format!("OpenSSH PEM encoding failed: {e}")))?;
                    Zeroizing::new(re_pem.to_string())
                } else {
                    pem
                };

                let algorithm = detect_algorithm(&decoded);
                let public_key = decoded
                    .public_key()
                    .to_openssh()
                    .map_err(|e| CoreError::Key(format!("public key export failed: {e}")))?;
                let fingerprint = decoded.fingerprint(HashAlg::Sha256).to_string();
                let comment = decoded.comment().to_string();

                let encrypted_private_key = vault.encrypt_str(final_pem.as_str())?;
                let encrypted_passphrase = match passphrase {
                    Some(p) => Some(vault.encrypt_str(p)?),
                    None => None,
                };

                Ok(StoredSshKey {
                    id: existing.id.clone(),
                    name: name.to_string(),
                    algorithm,
                    public_key,
                    fingerprint,
                    comment,
                    encrypted_private_key,
                    encrypted_passphrase,
                    created_at: existing.created_at.clone(),
                })
            }
        }
    }

    /// Scans the local machine's `~/.ssh` directory and `~/.ssh/config` `IdentityFile`
    /// directives using the canonical OpenSSH config parser.
    pub fn discover_local_keys() -> Vec<LocalKeyCandidate> {
        let Some(home) = dirs::home_dir() else {
            return vec![];
        };
        let ssh_dir = home.join(".ssh");
        let mut candidate_paths: Vec<PathBuf> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();

        let mut push_path = |p: PathBuf| {
            let key = p.to_string_lossy().to_lowercase();
            if p.is_file() && seen.insert(key) {
                candidate_paths.push(p);
            }
        };

        // 1. Standard supported OpenSSH default identity filenames in priority order
        for std_name in ["id_ed25519", "id_ecdsa", "id_rsa"] {
            push_path(ssh_dir.join(std_name));
        }

        // 2. IdentityFile directives via canonical ~/.ssh/config parser
        let cfg_path = ssh_dir.join("config");
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            for id_path in crate::storage::openssh_config::extract_identity_files(&raw) {
                push_path(PathBuf::from(id_path));
            }
        }

        // 3. Additional private key files inside ~/.ssh
        if let Ok(entries) = fs::read_dir(&ssh_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let lower = fname.to_ascii_lowercase();
                if lower.ends_with(".pub")
                    || lower == "config"
                    || lower.starts_with("known_hosts")
                    || lower.starts_with("authorized_keys")
                    || lower.ends_with(".tmp")
                {
                    continue;
                }
                if looks_like_private_key_file(&p) {
                    push_path(p);
                }
            }
        }

        candidate_paths
            .into_iter()
            .filter_map(|p| inspect_local_key(&p))
            .collect()
    }

    /// Resolves local identity files to try for `AuthType::LocalSsh`.
    /// When an explicit `identity_file` is provided, ONLY that file is tried (respecting
    /// `IdentitiesOnly`-like hygiene so unrelated local keys aren't leaked and `MaxAuthTries` isn't tripped).
    pub fn resolve_local_identity_paths(explicit: Option<&str>) -> Vec<PathBuf> {
        if let Some(raw) = explicit.map(str::trim).filter(|s| !s.is_empty()) {
            let expanded = expand_tilde(raw);
            return if expanded.is_file() {
                vec![expanded]
            } else {
                Vec::new()
            };
        }

        let mut paths = Vec::new();
        let mut seen = HashSet::new();
        if let Some(home) = dirs::home_dir() {
            let ssh_dir = home.join(".ssh");
            for name in ["id_ed25519", "id_ecdsa", "id_rsa"] {
                let p = ssh_dir.join(name);
                let k = p.to_string_lossy().to_lowercase();
                if p.is_file() && seen.insert(k) {
                    paths.push(p);
                }
            }
        }
        paths
    }
}

pub fn expand_tilde(path: &str) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\"))
        && let Some(home) = dirs::home_dir()
    {
        return home.join(rest);
    }
    PathBuf::from(path)
}

/// Heuristically determines whether a PEM/OpenSSH key file appears passphrase-encrypted.
pub fn is_likely_encrypted_key(pem: &str) -> bool {
    let trimmed = pem.trim();
    if trimmed.contains("ENCRYPTED PRIVATE KEY") || trimmed.contains("Proc-Type: 4,ENCRYPTED") {
        return true;
    }
    // OpenSSH private key header encodes ciphername ("none" if unencrypted, e.g. "aes256-ctr" if encrypted).
    if trimmed.contains("BEGIN OPENSSH PRIVATE KEY") {
        let body: String = trimmed
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with("-----"))
            .collect();
        if !body.is_empty() {
            use base64::{Engine, engine::general_purpose::STANDARD as B64};
            if let Ok(raw) = B64.decode(&body) {
                // Magic: "openssh-key-v1\0" (15 bytes) followed by u32 ciphername length + ciphername.
                if raw.starts_with(b"openssh-key-v1\0") && raw.len() >= 19 {
                    let len = u32::from_be_bytes([raw[15], raw[16], raw[17], raw[18]]) as usize;
                    if let Some(end) = 19usize.checked_add(len)
                        && raw.len() >= end
                    {
                        let cipher = &raw[19..end];
                        return cipher != b"none";
                    }
                }
            }
        }
    }
    false
}

fn looks_like_private_key_file(path: &Path) -> bool {
    let Ok(text) = KeyManager::read_key_file_bounded(path) else {
        return false;
    };
    !text.is_empty() && text.contains("PRIVATE KEY-----")
}

fn inspect_local_key(path: &Path) -> Option<LocalKeyCandidate> {
    let pem = KeyManager::read_key_file_bounded(path).ok()?;
    if !pem.contains("PRIVATE KEY-----") {
        return None;
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    let pub_path = PathBuf::from(format!("{}.pub", path.to_string_lossy()));
    let has_pub_file = pub_path.is_file();

    match russh::keys::decode_secret_key(&pem, None) {
        Ok(decoded) => {
            let alg = match decoded.algorithm() {
                Algorithm::Ed25519 => "ED25519",
                Algorithm::Ecdsa { .. } => "ECDSA",
                Algorithm::Rsa { .. } => "RSA",
                _ => "SSH KEY",
            };
            Some(LocalKeyCandidate {
                name,
                path: path.to_string_lossy().into_owned(),
                algorithm: alg.to_string(),
                encrypted: false,
                has_pub_file,
            })
        }
        Err(_) => {
            if !is_likely_encrypted_key(&pem) {
                return None;
            }
            let mut alg = "ENCRYPTED".to_string();
            if let Ok(pub_txt) = fs::read_to_string(&pub_path) {
                if pub_txt.starts_with("ssh-ed25519") {
                    alg = "ED25519".to_string();
                } else if pub_txt.starts_with("ecdsa-") {
                    alg = "ECDSA".to_string();
                } else if pub_txt.starts_with("ssh-rsa") {
                    alg = "RSA".to_string();
                }
            } else {
                let lower = name.to_ascii_lowercase();
                if lower.contains("ed25519") {
                    alg = "ED25519".to_string();
                } else if lower.contains("ecdsa") {
                    alg = "ECDSA".to_string();
                } else if lower.contains("rsa") {
                    alg = "RSA".to_string();
                }
            }
            Some(LocalKeyCandidate {
                name,
                path: path.to_string_lossy().into_owned(),
                algorithm: alg,
                encrypted: true,
                has_pub_file,
            })
        }
    }
}

fn detect_algorithm(key: &PrivateKey) -> KeyAlgorithm {
    match key.algorithm() {
        Algorithm::Ed25519 => KeyAlgorithm::Ed25519,
        Algorithm::Ecdsa { curve } => match curve {
            EcdsaCurve::NistP256 => KeyAlgorithm::EcdsaP256,
            EcdsaCurve::NistP384 => KeyAlgorithm::EcdsaP384,
            EcdsaCurve::NistP521 => KeyAlgorithm::EcdsaP521,
        },
        Algorithm::Rsa { .. } => match key.key_data() {
            ssh_key::private::KeypairData::Rsa(rsa) if rsa.key_size() >= 3072 => {
                KeyAlgorithm::Rsa4096
            }
            _ => KeyAlgorithm::Rsa2048,
        },
        _ => KeyAlgorithm::Other,
    }
}
