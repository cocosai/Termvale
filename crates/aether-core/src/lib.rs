pub mod crypto;
pub mod error;
pub mod keys;
pub mod local_fs;
pub mod logging;
pub mod models;
pub mod monitor;
pub mod sftp;
pub mod ssh;
pub mod storage;

use crate::crypto::SecretVault;
use crate::error::{CoreError, CoreResult};
use crate::keys::KeyManager;
use crate::local_fs::LocalFsService;
use crate::logging::LogService;
use crate::models::{
    AppSettings, AuthType, ConnectRequest, DirListing, HostProfile, HostUpsertRequest,
    ImportHostCandidate, ImportPreviewResult, KeyGenerateRequest, KeyImportRequest,
    KeyUpdateRequest, LocalKeyCandidate, LogCategory, LogEntry, LogLevel, ProxyConfig,
    ProxyConfigInput, ProxyType, ServerTelemetry, SessionInfo, Snippet, SnippetUpsertRequest,
    SshKeyMeta, StoredHost, StoredSshKey, TunnelCreateRequest, TunnelInfo,
};
use crate::monitor::MonitorService;
use crate::sftp::{SftpService, TransferProgressSink};
use crate::ssh::{SessionEventSink, SessionExitHook, SshManager, TunnelManager};
use crate::storage::{DataStore, KnownHostEntry, KnownHostsStore};
use chrono::Utc;
use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use uuid::Uuid;
use zeroize::{Zeroize, Zeroizing};

const PENDING_IMPORT_TTL: Duration = Duration::from_secs(600);

struct PendingImportBatch {
    created_at: Instant,
    candidates: Vec<ImportHostCandidate>,
}

impl Drop for PendingImportBatch {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        for c in &mut self.candidates {
            if let Some(ref mut pw) = c.password {
                pw.zeroize();
            }
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupPayload {
    version: u8,
    exported_at: String,
    hosts: Vec<BackupHost>,
    keys: Vec<BackupKey>,
    snippets: Vec<Snippet>,
    #[serde(default)]
    settings: Option<AppSettings>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHost {
    id: String,
    name: String,
    hostname: String,
    port: u16,
    username: String,
    auth_type: AuthType,
    password: Option<String>,
    key_id: Option<String>,
    identity_file: Option<String>,
    #[serde(default)]
    detected_os: Option<String>,
    #[serde(default)]
    proxy_type: ProxyType,
    proxy_jump_host_id: Option<String>,
    proxy_host: Option<String>,
    proxy_port: Option<u16>,
    proxy_username: Option<String>,
    proxy_password: Option<String>,
    group: String,
    tags: Vec<String>,
    color: String,
    keepalive_secs: u64,
    notes: String,
    #[serde(default)]
    created_at: Option<String>,
}

impl Drop for BackupHost {
    fn drop(&mut self) {
        if let Some(ref mut p) = self.password {
            p.zeroize();
        }
        if let Some(ref mut p) = self.proxy_password {
            p.zeroize();
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupKey {
    id: String,
    name: String,
    algorithm: crate::models::KeyAlgorithm,
    public_key: String,
    fingerprint: String,
    comment: String,
    private_key_pem: String,
    passphrase: Option<String>,
    created_at: String,
}

impl Drop for BackupKey {
    fn drop(&mut self) {
        self.private_key_pem.zeroize();
        if let Some(ref mut p) = self.passphrase {
            p.zeroize();
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRestoreSummary {
    pub hosts_imported: usize,
    pub keys_imported: usize,
    pub snippets_imported: usize,
}

/// Unified, platform-independent engine facade shared by Desktop (PC) and Mobile (Android/iOS).
pub struct AppCore {
    pub data_dir: PathBuf,
    pub vault: Arc<SecretVault>,
    pub store: Arc<DataStore>,
    pub known_hosts: Arc<KnownHostsStore>,
    pub logger: Arc<LogService>,
    pub ssh: Arc<SshManager>,
    pub tunnels: Arc<TunnelManager>,
    pub sftp: Arc<SftpService>,
    pub monitor: Arc<MonitorService>,
    /// Server-side cache of previewed import batches (10-min TTL + zeroize on drop)
    /// so plaintext imported passwords never cross IPC.
    pending_imports: DashMap<String, PendingImportBatch>,
}

impl AppCore {
    pub fn init(data_dir: PathBuf) -> CoreResult<Self> {
        fs::create_dir_all(&data_dir)?;
        let vault = Arc::new(SecretVault::open_or_init(&data_dir)?);
        let store = Arc::new(DataStore::open(&data_dir)?);
        let known_hosts = Arc::new(KnownHostsStore::open(&data_dir)?);
        let logger = Arc::new(LogService::open(&data_dir)?);
        let ssh = Arc::new(SshManager::new());
        let tunnels = Arc::new(TunnelManager::new());
        let sftp = Arc::new(SftpService::new());
        let monitor = Arc::new(MonitorService::new());

        logger.info(
            LogCategory::System,
            None,
            format!("AetherTerm Core v{} initialized", env!("CARGO_PKG_VERSION")),
        );

        Ok(Self {
            data_dir,
            vault,
            store,
            known_hosts,
            logger,
            ssh,
            tunnels,
            sftp,
            monitor,
            pending_imports: DashMap::new(),
        })
    }

    pub fn default_data_dir() -> PathBuf {
        dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("AetherTerm")
    }

    /* ============================= Hosts ============================= */

    pub fn list_hosts(&self) -> Vec<HostProfile> {
        self.store
            .list_hosts()
            .iter()
            .map(HostProfile::from)
            .collect()
    }

    pub fn upsert_host(&self, req: HostUpsertRequest) -> CoreResult<HostProfile> {
        let name = req.name.trim();
        let hostname = req.hostname.trim();
        let username = req.username.trim();

        if name.is_empty() || hostname.is_empty() {
            return Err(CoreError::InvalidInput(
                "Name and hostname are required".into(),
            ));
        }
        if req.port == 0 {
            return Err(CoreError::InvalidInput("Port must be 1-65535".into()));
        }

        let now = Utc::now().to_rfc3339();
        let existing = req.id.as_deref().and_then(|id| self.store.get_host(id));

        // Clear stale password when explicitly requested or when switching away from Password auth.
        let encrypted_password = if req.clear_password || req.auth_type != AuthType::Password {
            None
        } else {
            match req.password.as_deref() {
                Some(p) if !p.is_empty() => Some(self.vault.encrypt_str(p)?),
                _ => existing.as_ref().and_then(|e| e.encrypted_password.clone()),
            }
        };

        let proxy = build_stored_proxy(
            req.proxy.as_ref(),
            existing.as_ref().map(|e| &e.proxy),
            &self.vault,
        )?;

        let host = StoredHost {
            id: existing
                .as_ref()
                .map(|e| e.id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string()),
            name: name.to_string(),
            hostname: hostname.to_string(),
            port: req.port,
            username: username.to_string(),
            auth_type: req.auth_type,
            encrypted_password,
            key_id: if req.auth_type == AuthType::Key {
                req.key_id.filter(|s| !s.trim().is_empty())
            } else {
                None
            },
            identity_file: if req.auth_type == AuthType::LocalSsh {
                req.identity_file.filter(|s| !s.trim().is_empty())
            } else {
                None
            },
            proxy,
            group: if req.group.trim().is_empty() {
                "General".to_string()
            } else {
                req.group.trim().to_string()
            },
            tags: req
                .tags
                .into_iter()
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .collect(),
            color: if req.color.trim().is_empty() {
                "#6c72ff".to_string()
            } else {
                req.color
            },
            keepalive_secs: req.keepalive_secs,
            notes: req.notes,
            detected_os: existing
                .as_ref()
                .filter(|e| e.hostname == hostname && e.port == req.port)
                .and_then(|e| e.detected_os.clone()),
            last_connected_at: existing.as_ref().and_then(|e| e.last_connected_at.clone()),
            created_at: existing
                .as_ref()
                .map(|e| e.created_at.clone())
                .unwrap_or_else(|| now.clone()),
            updated_at: now,
        };

        let saved = self.store.save_host(host)?;
        self.logger.info(
            LogCategory::Hosts,
            None,
            format!(
                "{} host '{}' ({}@{}:{})",
                if existing.is_some() {
                    "Updated"
                } else {
                    "Added"
                },
                saved.name,
                saved.username,
                saved.hostname,
                saved.port
            ),
        );
        Ok(HostProfile::from(&saved))
    }

    pub fn delete_host(&self, host_id: &str) -> CoreResult<()> {
        if self.store.delete_host(host_id)? {
            self.logger
                .info(LogCategory::Hosts, None, format!("Deleted host {host_id}"));
        }
        Ok(())
    }

    pub fn import_ssh_config(&self) -> CoreResult<Vec<HostProfile>> {
        let Some(home) = dirs::home_dir() else {
            return Ok(vec![]);
        };
        let config_path = home.join(".ssh").join("config");
        if !config_path.exists() {
            return Ok(vec![]);
        }
        let raw = fs::read_to_string(&config_path)?;
        let parsed = self.store.parse_openssh_config(&raw);
        let existing = self.store.list_hosts();

        let to_save: Vec<StoredHost> = parsed
            .into_iter()
            .filter(|host| {
                !existing.iter().any(|e| {
                    e.hostname == host.hostname
                        && e.port == host.port
                        && e.username == host.username
                        && e.name == host.name
                })
            })
            .collect();

        let saved = self.store.save_hosts_batch(to_save)?;
        let added: Vec<HostProfile> = saved.iter().map(HostProfile::from).collect();
        self.logger.info(
            LogCategory::Hosts,
            None,
            format!("Imported {} host(s) from ~/.ssh/config", added.len()),
        );
        Ok(added)
    }

    /// Parses explicitly selected session files or directories into a deduplicated preview list.
    /// Plaintext passwords are kept server-side in `pending_imports` and redacted from the returned DTO.
    pub fn preview_import_paths(
        &self,
        source_id: &str,
        paths: Vec<String>,
    ) -> CoreResult<ImportPreviewResult> {
        let existing = self.store.list_hosts();
        let path_bufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        let mut res = storage::importers::preview_from_paths(source_id, &path_bufs, &existing)?;
        self.stash_and_redact_preview(&mut res);
        Ok(res)
    }

    /// Parses pasted config/CSV/JSON text into a deduplicated preview list (redacting passwords).
    pub fn preview_import_text(
        &self,
        source_id: &str,
        content: &str,
    ) -> CoreResult<ImportPreviewResult> {
        let existing = self.store.list_hosts();
        let mut res = storage::importers::preview_from_text(source_id, content, &existing)?;
        self.stash_and_redact_preview(&mut res);
        Ok(res)
    }

    fn prune_pending_imports(&self) {
        let now = Instant::now();
        self.pending_imports
            .retain(|_, b| now.duration_since(b.created_at) < PENDING_IMPORT_TTL);
        while self.pending_imports.len() >= 16 {
            let oldest = self
                .pending_imports
                .iter()
                .min_by_key(|e| e.value().created_at)
                .map(|e| e.key().clone());
            if let Some(k) = oldest {
                self.pending_imports.remove(&k);
            } else {
                break;
            }
        }
    }

    fn stash_and_redact_preview(&self, res: &mut ImportPreviewResult) {
        self.prune_pending_imports();
        let batch_id = Uuid::new_v4().to_string();
        self.pending_imports.insert(
            batch_id.clone(),
            PendingImportBatch {
                created_at: Instant::now(),
                candidates: res.candidates.clone(),
            },
        );
        res.batch_id = batch_id;
        for c in &mut res.candidates {
            c.has_password = c.password.is_some();
            c.password = None;
        }
    }

    /// Commits user-confirmed import candidates in ONE atomic batch write (O(N) instead of O(N^2)).
    /// If `batch_id` + `selected_indices` are supplied, resolves passwords server-side without ever exposing them to JS.
    pub fn commit_import_hosts(
        &self,
        candidates: Vec<ImportHostCandidate>,
        override_group: Option<String>,
        batch_id: Option<String>,
        selected_indices: Option<Vec<usize>>,
    ) -> CoreResult<Vec<HostProfile>> {
        self.prune_pending_imports();
        let mut commit_batch_id: Option<String> = None;
        let items: Vec<ImportHostCandidate> = if let (Some(bid), Some(indices)) = (
            batch_id.as_deref().filter(|s| !s.is_empty()),
            selected_indices,
        ) {
            let batch_ref = self.pending_imports.get(bid).ok_or_else(|| {
                CoreError::InvalidInput(
                    "Import preview expired; please preview the file again before importing".into(),
                )
            })?;
            let mut seen_idx = HashSet::new();
            let picked: Vec<ImportHostCandidate> = indices
                .into_iter()
                .filter(|i| seen_idx.insert(*i))
                .filter_map(|i| batch_ref.candidates.get(i).cloned())
                .collect();
            commit_batch_id = Some(bid.to_string());
            picked
        } else {
            candidates
        };

        let palette = [
            "#6c72ff", "#38bdf8", "#22c55e", "#f59e0b", "#f43f5e", "#a78bfa", "#14b8a6",
        ];
        let settings = self.store.get_settings();
        let now = Utc::now().to_rfc3339();
        let override_grp = override_group
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let mut to_save = Vec::with_capacity(items.len());
        for (idx, mut item) in items.into_iter().enumerate() {
            let hostname = item.hostname.trim().to_string();
            if hostname.is_empty() {
                if let Some(ref mut pwd) = item.password {
                    pwd.zeroize();
                }
                continue;
            }
            let name = if item.name.trim().is_empty() {
                hostname.clone()
            } else {
                item.name.trim().to_string()
            };
            let encrypted_password = match item.password.as_deref() {
                Some(pw) if !pw.is_empty() => Some(self.vault.encrypt_str(pw)?),
                _ => None,
            };
            if let Some(ref mut pwd) = item.password {
                pwd.zeroize();
            }
            let group = override_grp.clone().unwrap_or_else(|| {
                if item.group.trim().is_empty() {
                    "Imported".to_string()
                } else {
                    item.group.trim().to_string()
                }
            });
            let color = palette[idx % palette.len()].to_string();
            to_save.push(StoredHost {
                id: Uuid::new_v4().to_string(),
                name,
                hostname,
                port: if item.port == 0 {
                    settings.default_port
                } else {
                    item.port
                },
                username: item.username.trim().to_string(),
                auth_type: item.auth_type,
                encrypted_password,
                key_id: None,
                identity_file: item.identity_file.filter(|s| !s.trim().is_empty()),
                proxy: ProxyConfig::default(),
                group,
                tags: item.tags,
                color,
                keepalive_secs: settings.default_keepalive_secs,
                notes: item.notes,
                detected_os: None,
                last_connected_at: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            });
        }

        let saved = self.store.save_hosts_batch(to_save)?;
        // Remove server-side preview batch ONLY after atomic disk write succeeds.
        if let Some(bid) = commit_batch_id {
            self.pending_imports.remove(&bid);
        }
        let added: Vec<HostProfile> = saved.iter().map(HostProfile::from).collect();

        self.logger.info(
            LogCategory::Hosts,
            None,
            format!("Imported {} host(s) cleanly", added.len()),
        );
        Ok(added)
    }

    /* ============================= Known Hosts ============================= */

    pub fn list_known_hosts(&self) -> Vec<KnownHostEntry> {
        self.known_hosts.list()
    }

    pub fn forget_known_host(&self, id: &str) -> CoreResult<bool> {
        let removed = self.known_hosts.forget(id)?;
        if removed {
            self.logger.warn(
                LogCategory::Ssh,
                None,
                format!("Removed trusted host fingerprint '{id}'"),
            );
        }
        Ok(removed)
    }

    /* ============================= SSH Keys ============================= */

    pub fn list_keys(&self) -> Vec<SshKeyMeta> {
        self.store
            .list_keys()
            .iter()
            .map(SshKeyMeta::from)
            .collect()
    }

    pub fn discover_local_keys(&self) -> Vec<LocalKeyCandidate> {
        KeyManager::discover_local_keys()
    }

    pub fn generate_key(&self, req: KeyGenerateRequest) -> CoreResult<SshKeyMeta> {
        let stored = KeyManager::generate(req, &self.vault)?;
        let saved = self.store.save_key(stored)?;
        self.logger.info(
            LogCategory::Keys,
            None,
            format!(
                "Generated {:?} SSH key '{}' ({})",
                saved.algorithm, saved.name, saved.fingerprint
            ),
        );
        Ok(SshKeyMeta::from(&saved))
    }

    pub fn import_key(&self, req: KeyImportRequest) -> CoreResult<SshKeyMeta> {
        let stored = KeyManager::import(req, &self.vault)?;
        let saved = self.store.save_key(stored)?;
        self.logger.info(
            LogCategory::Keys,
            None,
            format!(
                "Imported {:?} SSH key '{}' ({})",
                saved.algorithm, saved.name, saved.fingerprint
            ),
        );
        Ok(SshKeyMeta::from(&saved))
    }

    pub fn import_key_from_file(
        &self,
        name: String,
        file_path: &Path,
        passphrase: Option<String>,
    ) -> CoreResult<SshKeyMeta> {
        let pem = KeyManager::read_key_file_bounded(file_path)?;
        self.import_key(KeyImportRequest {
            name,
            private_key_pem: pem.to_string(),
            passphrase,
        })
    }

    pub fn update_key(&self, req: KeyUpdateRequest) -> CoreResult<SshKeyMeta> {
        let existing = self
            .store
            .get_key(&req.id)
            .ok_or_else(|| CoreError::NotFound(format!("SSH key '{}' not found", req.id)))?;
        let updated = KeyManager::update(&existing, req, &self.vault)?;
        let saved = self.store.save_key(updated)?;
        self.logger.info(
            LogCategory::Keys,
            None,
            format!(
                "Updated {:?} SSH key '{}' ({})",
                saved.algorithm, saved.name, saved.fingerprint
            ),
        );
        Ok(SshKeyMeta::from(&saved))
    }

    pub fn delete_key(&self, key_id: &str) -> CoreResult<()> {
        if self.store.delete_key(key_id)? {
            let cleared = self.store.clear_key_references(key_id)?;
            self.logger.info(
                LogCategory::Keys,
                None,
                format!("Removed SSH key {key_id} (unlinked {cleared} host(s))"),
            );
        }
        Ok(())
    }

    /* ============================= Snippets ============================= */

    pub fn list_snippets(&self) -> Vec<Snippet> {
        self.store.list_snippets()
    }

    pub fn upsert_snippet(&self, req: SnippetUpsertRequest) -> CoreResult<Snippet> {
        let name = req.name.trim();
        let command = req.command.trim();
        if name.is_empty() || command.is_empty() {
            return Err(CoreError::InvalidInput(
                "Snippet name and command are required".into(),
            ));
        }
        let now = Utc::now().to_rfc3339();
        let existing = req.id.as_deref().and_then(|id| self.store.get_snippet(id));
        let snippet = Snippet {
            id: existing
                .as_ref()
                .map(|s| s.id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string()),
            name: name.to_string(),
            command: command.to_string(),
            category: if req.category.trim().is_empty() {
                "General".to_string()
            } else {
                req.category.trim().to_string()
            },
            description: req.description.trim().to_string(),
            auto_enter: req.auto_enter,
            created_at: existing
                .as_ref()
                .map(|s| s.created_at.clone())
                .unwrap_or_else(|| now.clone()),
            updated_at: now,
        };
        self.store.save_snippet(snippet)
    }

    pub fn delete_snippet(&self, id: &str) -> CoreResult<bool> {
        self.store.delete_snippet(id)
    }

    /* ============================= Encrypted Vault Backup ============================= */

    pub fn export_encrypted_backup(&self, passphrase: &str) -> CoreResult<String> {
        let mut hosts = Vec::new();
        for h in self.store.list_hosts() {
            let password = match h.encrypted_password.as_deref() {
                Some(enc) => Some(self.vault.decrypt_str(enc).map_err(|e| {
                    CoreError::Crypto(format!(
                        "failed to decrypt password for host '{}': {e}",
                        h.name
                    ))
                })?),
                None => None,
            };
            let proxy_password = match h.proxy.encrypted_password.as_deref() {
                Some(enc) => Some(self.vault.decrypt_str(enc).map_err(|e| {
                    CoreError::Crypto(format!(
                        "failed to decrypt proxy password for host '{}': {e}",
                        h.name
                    ))
                })?),
                None => None,
            };
            hosts.push(BackupHost {
                id: h.id,
                name: h.name,
                hostname: h.hostname,
                port: h.port,
                username: h.username,
                auth_type: h.auth_type,
                password,
                key_id: h.key_id,
                identity_file: h.identity_file,
                detected_os: h.detected_os,
                proxy_type: h.proxy.proxy_type,
                proxy_jump_host_id: h.proxy.jump_host_id,
                proxy_host: h.proxy.host,
                proxy_port: h.proxy.port,
                proxy_username: h.proxy.username,
                proxy_password,
                group: h.group,
                tags: h.tags,
                color: h.color,
                keepalive_secs: h.keepalive_secs,
                notes: h.notes,
                created_at: Some(h.created_at),
            });
        }

        let mut keys = Vec::new();
        for k in self.store.list_keys() {
            let private_key_pem =
                self.vault
                    .decrypt_str(&k.encrypted_private_key)
                    .map_err(|e| {
                        CoreError::Crypto(format!(
                            "failed to decrypt private key '{}': {e}",
                            k.name
                        ))
                    })?;
            let passphrase = match k.encrypted_passphrase.as_deref() {
                Some(enc) => Some(self.vault.decrypt_str(enc).map_err(|e| {
                    CoreError::Crypto(format!(
                        "failed to decrypt passphrase for key '{}': {e}",
                        k.name
                    ))
                })?),
                None => None,
            };
            keys.push(BackupKey {
                id: k.id,
                name: k.name,
                algorithm: k.algorithm,
                public_key: k.public_key,
                fingerprint: k.fingerprint,
                comment: k.comment,
                private_key_pem,
                passphrase,
                created_at: k.created_at,
            });
        }

        let payload = BackupPayload {
            version: 1,
            exported_at: Utc::now().to_rfc3339(),
            hosts,
            keys,
            snippets: self.store.list_snippets(),
            settings: None,
        };
        let raw = Zeroizing::new(serde_json::to_vec(&payload)?);
        let blob = SecretVault::encrypt_backup_blob(passphrase, &raw)?;
        self.logger.info(
            LogCategory::System,
            None,
            format!(
                "Exported encrypted backup ({} hosts, {} keys, {} snippets)",
                payload.hosts.len(),
                payload.keys.len(),
                payload.snippets.len()
            ),
        );
        Ok(blob)
    }

    pub fn import_encrypted_backup(
        &self,
        passphrase: &str,
        blob: &str,
    ) -> CoreResult<BackupRestoreSummary> {
        let plain = SecretVault::decrypt_backup_blob(passphrase, blob)?;
        let payload: BackupPayload = serde_json::from_slice(&plain)
            .map_err(|e| CoreError::InvalidInput(format!("corrupt backup payload: {e}")))?;
        if payload.version != 1 {
            return Err(CoreError::InvalidInput(format!(
                "unsupported backup payload version {}",
                payload.version
            )));
        }

        let now = Utc::now().to_rfc3339();
        let mut keys_to_save = Vec::with_capacity(payload.keys.len());
        for k in &payload.keys {
            if k.id.trim().is_empty()
                || k.name.trim().is_empty()
                || k.private_key_pem.trim().is_empty()
            {
                return Err(CoreError::InvalidInput(
                    "Backup contains an invalid or incomplete SSH key entry".into(),
                ));
            }
            // Validate via russh decoder so OpenSSH, PEM, PKCS#8, AND PuTTY .ppk keys are all supported.
            russh::keys::decode_secret_key(
                k.private_key_pem.trim(),
                k.passphrase.as_deref().filter(|p| !p.is_empty()),
            )
            .map_err(|e| {
                CoreError::InvalidInput(format!(
                    "Backup contains an unreadable SSH key '{}': {e}",
                    k.name
                ))
            })?;
            let encrypted_private_key = self.vault.encrypt_str(&k.private_key_pem)?;
            let encrypted_passphrase = match k.passphrase.as_deref() {
                Some(p) if !p.is_empty() => Some(self.vault.encrypt_str(p)?),
                _ => None,
            };
            keys_to_save.push(StoredSshKey {
                id: k.id.clone(),
                name: k.name.clone(),
                algorithm: k.algorithm,
                public_key: k.public_key.clone(),
                fingerprint: k.fingerprint.clone(),
                comment: k.comment.clone(),
                encrypted_private_key,
                encrypted_passphrase,
                created_at: if k.created_at.trim().is_empty() {
                    now.clone()
                } else {
                    k.created_at.clone()
                },
            });
        }

        let mut hosts_to_save = Vec::with_capacity(payload.hosts.len());
        for h in &payload.hosts {
            if h.id.trim().is_empty() || h.hostname.trim().is_empty() || h.port == 0 {
                return Err(CoreError::InvalidInput(
                    "Backup contains an invalid host entry (missing id, hostname, or port)".into(),
                ));
            }
            let encrypted_password = match h.password.as_deref() {
                Some(p) if !p.is_empty() => Some(self.vault.encrypt_str(p)?),
                _ => None,
            };
            let encrypted_proxy_password = match h.proxy_password.as_deref() {
                Some(p) if !p.is_empty() => Some(self.vault.encrypt_str(p)?),
                _ => None,
            };
            hosts_to_save.push(StoredHost {
                id: h.id.clone(),
                name: if h.name.trim().is_empty() {
                    h.hostname.clone()
                } else {
                    h.name.clone()
                },
                hostname: h.hostname.clone(),
                port: h.port,
                username: h.username.clone(),
                auth_type: h.auth_type,
                encrypted_password,
                key_id: h.key_id.clone(),
                identity_file: h.identity_file.clone(),
                proxy: ProxyConfig {
                    proxy_type: h.proxy_type,
                    jump_host_id: h.proxy_jump_host_id.clone(),
                    host: h.proxy_host.clone(),
                    port: h.proxy_port,
                    username: h.proxy_username.clone(),
                    encrypted_password: encrypted_proxy_password,
                },
                group: h.group.clone(),
                tags: h.tags.clone(),
                color: h.color.clone(),
                keepalive_secs: h.keepalive_secs,
                notes: h.notes.clone(),
                detected_os: h.detected_os.clone(),
                last_connected_at: None,
                created_at: h
                    .created_at
                    .as_ref()
                    .filter(|s| !s.trim().is_empty())
                    .cloned()
                    .unwrap_or_else(|| now.clone()),
                updated_at: now.clone(),
            });
        }

        for sn in &payload.snippets {
            if sn.id.trim().is_empty() || sn.name.trim().is_empty() || sn.command.trim().is_empty()
            {
                return Err(CoreError::InvalidInput(
                    "Backup contains an invalid snippet entry (missing id, name, or command)"
                        .into(),
                ));
            }
        }

        let keys_imported = self.store.save_keys_batch(keys_to_save)?.len();
        let hosts_imported = self.store.save_hosts_batch(hosts_to_save)?.len();
        let snippets_imported = self.store.save_snippets_batch(payload.snippets)?.len();

        self.logger.info(
            LogCategory::System,
            None,
            format!(
                "Restored encrypted backup ({hosts_imported} hosts, {keys_imported} keys, {snippets_imported} snippets)"
            ),
        );

        Ok(BackupRestoreSummary {
            hosts_imported,
            keys_imported,
            snippets_imported,
        })
    }

    /// Validates that a WebView-supplied export target is not inside sensitive application or `~/.ssh`
    /// directories and matches an allowed export file extension.
    pub fn validate_user_export_path(
        &self,
        target: &Path,
        allowed_exts: &[&str],
    ) -> CoreResult<()> {
        if target.as_os_str().is_empty() {
            return Err(CoreError::InvalidInput("Target path is empty".into()));
        }
        if target
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(CoreError::InvalidInput(
                "Relative parent path traversal ('..') is not allowed".into(),
            ));
        }
        if !allowed_exts.is_empty() {
            let ext = target
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !allowed_exts.iter().any(|allowed| *allowed == ext) {
                return Err(CoreError::InvalidInput(format!(
                    "Unsupported export file extension '.{ext}'"
                )));
            }
        }

        let raw_parent = match target.parent() {
            Some(p) if !p.as_os_str().is_empty() => p,
            _ => Path::new("."),
        };
        let canon_target = normalize_path_for_confinement(target);
        let canon_parent = normalize_path_for_confinement(raw_parent);
        let check_dir = |forbidden: &Path| -> bool {
            let canon_f = normalize_path_for_confinement(forbidden);
            #[cfg(windows)]
            {
                let t_low = normalize_win_path(&canon_target);
                let p_low = normalize_win_path(&canon_parent);
                let f_low = normalize_win_path(&canon_f);
                let f_prefix = format!("{f_low}\\");
                t_low == f_low
                    || t_low.starts_with(&f_prefix)
                    || p_low == f_low
                    || p_low.starts_with(&f_prefix)
            }
            #[cfg(not(windows))]
            {
                canon_target.starts_with(&canon_f) || canon_parent.starts_with(&canon_f)
            }
        };

        if check_dir(&self.data_dir) {
            return Err(CoreError::InvalidInput(
                "Refusing to write exports inside AetherTerm's internal data directory".into(),
            ));
        }
        if let Some(home) = dirs::home_dir()
            && check_dir(&home.join(".ssh"))
        {
            return Err(CoreError::InvalidInput(
                "Refusing to overwrite files inside ~/.ssh".into(),
            ));
        }
        Ok(())
    }

    /// Gracefully cancels transfers, stops all tunnels, disconnects SSH sessions concurrently,
    /// and flushes pending audit logs on app exit.
    pub async fn shutdown(&self) {
        self.sftp.cancel_all();
        self.tunnels.stop_all().await;
        // Cap disconnect_all so one stalled TCP session never prevents audit logs from flushing within the 2s exit window.
        let _ = tokio::time::timeout(Duration::from_millis(1400), self.ssh.disconnect_all()).await;
        self.logger.flush(Duration::from_millis(400));
    }

    /* ============================= SSH Sessions & Tunnels ============================= */

    pub async fn connect_ssh(
        &self,
        req: ConnectRequest,
        sink: SessionEventSink,
    ) -> CoreResult<SessionInfo> {
        let ssh_ref = Arc::clone(&self.ssh);
        let mon_ref = Arc::clone(&self.monitor);
        let tun_ref = Arc::clone(&self.tunnels);
        let on_closed: SessionExitHook = Arc::new(move |sid: &str| {
            let removed_session = ssh_ref.remove_silent(sid);
            mon_ref.clear_session(sid);
            let tun = Arc::clone(&tun_ref);
            let sid_owned = sid.to_string();
            if let Ok(rt) = tokio::runtime::Handle::try_current() {
                rt.spawn(async move {
                    tun.stop_session_tunnels(&sid_owned).await;
                    if let Some(sess) = removed_session {
                        sess.disconnect().await;
                    }
                });
            }
        });

        self.ssh
            .connect(
                req,
                Arc::clone(&self.store),
                Arc::clone(&self.vault),
                Arc::clone(&self.known_hosts),
                Arc::clone(&self.logger),
                sink,
                Some(on_closed),
            )
            .await
    }

    pub async fn write_ssh(&self, session_id: &str, data: Vec<u8>) -> CoreResult<()> {
        self.ssh.get(session_id)?.write(data).await
    }

    pub async fn resize_ssh(&self, session_id: &str, cols: u32, rows: u32) -> CoreResult<()> {
        self.ssh.get(session_id)?.resize(cols, rows).await
    }

    pub async fn disconnect_ssh(&self, session_id: &str) -> CoreResult<()> {
        self.tunnels.stop_session_tunnels(session_id).await;
        self.monitor.clear_session(session_id);
        self.ssh.disconnect(session_id, &self.logger).await
    }

    pub fn list_sessions(&self) -> Vec<SessionInfo> {
        self.ssh.list()
    }

    pub async fn start_tunnel(&self, req: TunnelCreateRequest) -> CoreResult<TunnelInfo> {
        let session = self.ssh.get(&req.session_id)?;
        self.tunnels
            .start_tunnel(session, req, Arc::clone(&self.logger))
            .await
    }

    pub fn list_tunnels(&self, session_id: Option<&str>) -> Vec<TunnelInfo> {
        self.tunnels.list_tunnels(session_id)
    }

    pub async fn stop_tunnel(&self, tunnel_id: &str) -> CoreResult<bool> {
        self.tunnels.stop_tunnel(tunnel_id, &self.logger).await
    }

    /* ============================= Telemetry & Processes ============================= */

    pub async fn monitor_snapshot(&self, session_id: &str) -> CoreResult<ServerTelemetry> {
        let session = self.ssh.get(session_id)?;
        self.monitor.snapshot(&session, &self.store).await
    }

    pub async fn detect_host_os(&self, session_id: &str) -> CoreResult<Option<String>> {
        let session = self.ssh.get(session_id)?;
        let Some(host_id) = session.info.host_id.as_deref() else {
            return Ok(None);
        };

        let (output, exit_code) = session
            .exec_command(
                "if [ -r /etc/os-release ]; then sed -n 's/^PRETTY_NAME=//p' /etc/os-release | head -n 1 | tr -d '\"'; elif command -v sw_vers >/dev/null 2>&1; then printf '%s ' \"$(sw_vers -productName 2>/dev/null)\"; sw_vers -productVersion 2>/dev/null; else uname -s 2>/dev/null; fi",
                Duration::from_secs(4),
            )
            .await?;
        if exit_code != 0 {
            return Ok(None);
        }

        let detected_os = output
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(|line| {
                line.trim_matches(['\'', '"'])
                    .chars()
                    .take(256)
                    .collect::<String>()
            })
            .filter(|line| !line.is_empty());
        let Some(detected_os) = detected_os else {
            return Ok(None);
        };

        let saved = self.store.set_host_detected_os(
            host_id,
            &session.info.hostname,
            session.info.port,
            &detected_os,
        )?;
        Ok(saved.map(|host| host.detected_os.unwrap_or(detected_os)))
    }

    pub async fn monitor_kill_process(
        &self,
        session_id: &str,
        pid: u32,
        force: bool,
    ) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.monitor
            .kill_process(&session, pid, force, &self.logger)
            .await
    }

    /* ============================= Local FS & SFTP ============================= */

    pub fn list_local_dir(&self, path: Option<&str>) -> CoreResult<DirListing> {
        LocalFsService::list_dir(path)
    }

    pub async fn sftp_list_dir(
        &self,
        session_id: &str,
        path: Option<&str>,
    ) -> CoreResult<DirListing> {
        let session = self.ssh.get(session_id)?;
        self.sftp.list_dir(&session, path).await
    }

    pub async fn sftp_mkdir(&self, session_id: &str, path: &str) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.sftp.mkdir(&session, path, &self.logger).await
    }

    pub async fn sftp_rename(
        &self,
        session_id: &str,
        old_path: &str,
        new_path: &str,
    ) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.sftp
            .rename(&session, old_path, new_path, &self.logger)
            .await
    }

    pub async fn sftp_delete(&self, session_id: &str, path: &str, is_dir: bool) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.sftp.delete(&session, path, is_dir, &self.logger).await
    }

    pub async fn sftp_chmod(
        &self,
        session_id: &str,
        path: &str,
        mode_octal: u32,
    ) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.sftp
            .chmod(&session, path, mode_octal, &self.logger)
            .await
    }

    pub async fn sftp_read_text(&self, session_id: &str, path: &str) -> CoreResult<String> {
        let session = self.ssh.get(session_id)?;
        self.sftp.read_text(&session, path).await
    }

    pub async fn sftp_write_text(
        &self,
        session_id: &str,
        path: &str,
        content: &str,
    ) -> CoreResult<()> {
        let session = self.ssh.get(session_id)?;
        self.sftp
            .write_text(&session, path, content, &self.logger)
            .await
    }

    pub async fn sftp_upload(
        &self,
        session_id: &str,
        local_path: &str,
        remote_path: &str,
        transfer_id: Option<String>,
        on_progress: TransferProgressSink,
    ) -> CoreResult<String> {
        let session = self.ssh.get(session_id)?;
        self.sftp
            .upload_file(
                &session,
                local_path,
                remote_path,
                transfer_id,
                &self.logger,
                on_progress,
            )
            .await
    }

    pub async fn sftp_download(
        &self,
        session_id: &str,
        remote_path: &str,
        local_path: &str,
        transfer_id: Option<String>,
        on_progress: TransferProgressSink,
    ) -> CoreResult<String> {
        self.validate_user_export_path(Path::new(local_path), &[])?;
        let session = self.ssh.get(session_id)?;
        self.sftp
            .download_file(
                &session,
                remote_path,
                local_path,
                transfer_id,
                &self.logger,
                on_progress,
            )
            .await
    }

    pub fn sftp_cancel_transfer(&self, transfer_id: &str) {
        self.sftp.cancel_transfer(transfer_id);
    }

    /* ============================= Settings & Logs ============================= */

    pub fn get_settings(&self) -> AppSettings {
        self.store.get_settings()
    }

    pub fn save_settings(&self, settings: AppSettings) -> CoreResult<AppSettings> {
        let saved = self.store.save_settings(settings)?;
        if !saved.allow_remote_geo_lookup {
            self.monitor.clear_remote_geo();
        }
        Ok(saved)
    }

    pub fn reset_settings(&self) -> CoreResult<AppSettings> {
        let defaults = AppSettings::default();
        self.logger.info(
            LogCategory::System,
            None,
            "Reset application settings to defaults",
        );
        self.save_settings(defaults)
    }

    pub fn list_logs(
        &self,
        level: Option<LogLevel>,
        category: Option<LogCategory>,
        query: Option<&str>,
    ) -> Vec<LogEntry> {
        self.logger.query(level, category, query)
    }

    pub fn clear_logs(&self) -> CoreResult<()> {
        self.logger.clear()
    }

    pub fn export_logs(&self, file_path: &Path, format: &str) -> CoreResult<usize> {
        self.logger.export(file_path, format)
    }
}

fn build_stored_proxy(
    input: Option<&ProxyConfigInput>,
    existing: Option<&ProxyConfig>,
    vault: &SecretVault,
) -> CoreResult<ProxyConfig> {
    let Some(inp) = input else {
        return Ok(existing.cloned().unwrap_or_default());
    };
    if inp.proxy_type == ProxyType::None {
        return Ok(ProxyConfig::default());
    }
    if inp.proxy_type == ProxyType::JumpHost {
        return Ok(ProxyConfig {
            proxy_type: ProxyType::JumpHost,
            jump_host_id: inp.jump_host_id.clone().filter(|s| !s.trim().is_empty()),
            host: None,
            port: None,
            username: None,
            encrypted_password: None,
        });
    }
    let encrypted_password = if inp.clear_password {
        None
    } else {
        match inp.password.as_deref() {
            Some(p) if !p.is_empty() => Some(vault.encrypt_str(p)?),
            _ => existing.and_then(|e| e.encrypted_password.clone()),
        }
    };
    Ok(ProxyConfig {
        proxy_type: inp.proxy_type,
        jump_host_id: None,
        host: inp.host.clone().filter(|s| !s.trim().is_empty()),
        port: inp.port.filter(|&p| p > 0),
        username: inp.username.clone().filter(|s| !s.trim().is_empty()),
        encrypted_password,
    })
}

/// Canonicalizes the deepest existing ancestor of `path` and re-appends any non-existent
/// trailing components so path confinement holds even for not-yet-created subdirectories.
fn normalize_path_for_confinement(path: &Path) -> PathBuf {
    let input = if path.as_os_str().is_empty() {
        PathBuf::from(".")
    } else if path.is_relative() {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    } else {
        path.to_path_buf()
    };

    if let Ok(canon) = fs::canonicalize(&input) {
        return canon;
    }

    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = input.as_path();
    loop {
        if let Ok(canon) = fs::canonicalize(cur) {
            let mut out = canon;
            for seg in tail.into_iter().rev() {
                out.push(seg);
            }
            return out;
        }
        match (cur.file_name(), cur.parent()) {
            (Some(name), Some(parent)) if !parent.as_os_str().is_empty() => {
                tail.push(name.to_os_string());
                cur = parent;
            }
            _ => return input,
        }
    }
}

#[cfg(windows)]
fn normalize_win_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let stripped = if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw.into_owned()
    };
    stripped
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}
