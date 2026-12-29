use crate::error::CoreResult;
use crate::storage::atomic::write_json_atomic;
use chrono::Utc;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHostEntry {
    pub id: String,
    pub host: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub first_seen_at: String,
    pub last_seen_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostKeyStatus {
    Trusted,
    Unknown,
    Mismatch { expected: String, actual: String },
}

/// Interactive Trust-On-First-Use (TOFU) host key fingerprint store keyed by `(host, algorithm)`.
pub struct KnownHostsStore {
    path: PathBuf,
    entries: RwLock<BTreeMap<String, KnownHostEntry>>,
}

impl KnownHostsStore {
    pub fn normalize_host(host: &str) -> String {
        host.trim().to_ascii_lowercase()
    }

    pub fn make_key(host: &str, algorithm: &str) -> String {
        format!("{}|{}", Self::normalize_host(host), algorithm.trim())
    }

    pub fn open(data_dir: &Path) -> CoreResult<Self> {
        let path = data_dir.join("known_hosts.json");
        let entries = if path.exists() {
            let raw = fs::read_to_string(&path)?;
            if raw.trim().is_empty() {
                BTreeMap::new()
            } else if let Ok(v2) = serde_json::from_str::<BTreeMap<String, KnownHostEntry>>(&raw) {
                let mut normalized = BTreeMap::new();
                for mut entry in v2.into_values() {
                    entry.host = Self::normalize_host(&entry.host);
                    entry.id = Self::make_key(&entry.host, &entry.algorithm);
                    normalized.insert(entry.id.clone(), entry);
                }
                normalized
            } else if let Ok(v1) = serde_json::from_str::<BTreeMap<String, String>>(&raw) {
                // Transparently migrate legacy v1 `host -> fingerprint` entries.
                let now = Utc::now().to_rfc3339();
                let mut migrated = BTreeMap::new();
                for (host, fp) in v1 {
                    let norm_host = Self::normalize_host(&host);
                    let id = Self::make_key(&norm_host, "legacy");
                    migrated.insert(
                        id.clone(),
                        KnownHostEntry {
                            id,
                            host: norm_host,
                            algorithm: "legacy".to_string(),
                            fingerprint: fp,
                            first_seen_at: now.clone(),
                            last_seen_at: now.clone(),
                        },
                    );
                }
                let _ = write_json_atomic(&path, &migrated);
                migrated
            } else {
                // Preserve corrupt file for investigation instead of silently wiping.
                let stamp = Utc::now().format("%Y%m%dT%H%M%S");
                let bak = path.with_file_name(format!("known_hosts.json.corrupt.{stamp}.bak"));
                let _ = fs::copy(&path, bak);
                BTreeMap::new()
            }
        } else {
            BTreeMap::new()
        };

        Ok(Self {
            path,
            entries: RwLock::new(entries),
        })
    }

    /// Returns the known SSH key algorithm names for a given host (used to prioritize
    /// the host's trusted key algorithm during SSH handshake).
    pub fn known_algorithms_for_host(&self, host: &str) -> Vec<String> {
        let norm = Self::normalize_host(host);
        self.entries
            .read()
            .values()
            .filter(|e| e.host == norm && e.algorithm != "legacy")
            .map(|e| e.algorithm.clone())
            .collect()
    }

    /// Checks whether `(host, algorithm, fingerprint)` is trusted, unknown, or mismatched.
    ///
    /// Anti-MITM algorithm-substitution guard: if ANY key is already pinned for `host`
    /// under a different algorithm, presenting an unseen key under another algorithm
    /// MUST trigger `HostKeyStatus::Mismatch` (never downgrade to benign `Unknown`).
    pub fn verify(&self, host: &str, algorithm: &str, fingerprint: &str) -> HostKeyStatus {
        let norm_host = Self::normalize_host(host);
        let guard = self.entries.read();

        let exact_id = Self::make_key(&norm_host, algorithm);
        if let Some(existing) = guard.get(&exact_id) {
            if existing.fingerprint == fingerprint {
                return HostKeyStatus::Trusted;
            }
            return HostKeyStatus::Mismatch {
                expected: existing.fingerprint.clone(),
                actual: fingerprint.to_string(),
            };
        }

        // Check legacy v1 entry (migrated with algorithm = "legacy") for seamless upgrade.
        let legacy_id = Self::make_key(&norm_host, "legacy");
        if let Some(legacy) = guard.get(&legacy_id) {
            if legacy.fingerprint == fingerprint {
                return HostKeyStatus::Trusted;
            }
            return HostKeyStatus::Mismatch {
                expected: legacy.fingerprint.clone(),
                actual: fingerprint.to_string(),
            };
        }

        // Algorithm-substitution MITM guard: reject unseen key if host already has a pinned key.
        if let Some(other) = guard.values().find(|e| e.host == norm_host) {
            return HostKeyStatus::Mismatch {
                expected: format!("{} ({})", other.fingerprint, other.algorithm),
                actual: fingerprint.to_string(),
            };
        }

        HostKeyStatus::Unknown
    }

    /// Explicitly persists a verified host key fingerprint (atomic write BEFORE updating memory).
    pub fn trust(
        &self,
        host: &str,
        algorithm: &str,
        fingerprint: &str,
    ) -> CoreResult<KnownHostEntry> {
        let norm_host = Self::normalize_host(host);
        let mut guard = self.entries.write();
        let mut next = guard.clone();
        let id = Self::make_key(&norm_host, algorithm);
        let now = Utc::now().to_rfc3339();

        // Remove legacy entry if upgrading to algorithm-specific key.
        next.remove(&Self::make_key(&norm_host, "legacy"));

        let first_seen_at = next
            .get(&id)
            .map(|e| e.first_seen_at.clone())
            .unwrap_or_else(|| now.clone());

        let entry = KnownHostEntry {
            id: id.clone(),
            host: norm_host,
            algorithm: algorithm.to_string(),
            fingerprint: fingerprint.to_string(),
            first_seen_at,
            last_seen_at: now,
        };
        next.insert(id, entry.clone());
        write_json_atomic(&self.path, &next)?;
        *guard = next;
        Ok(entry)
    }

    /// Replaces ALL previously pinned keys for `host` (across every algorithm) with the new verified key.
    /// Used when the user explicitly confirms replacing a mismatched host key so stale keys cannot linger.
    pub fn replace_host(
        &self,
        host: &str,
        algorithm: &str,
        fingerprint: &str,
    ) -> CoreResult<KnownHostEntry> {
        let norm_host = Self::normalize_host(host);
        let mut guard = self.entries.write();
        let mut next = guard.clone();
        next.retain(|_, e| e.host != norm_host);

        let id = Self::make_key(&norm_host, algorithm);
        let now = Utc::now().to_rfc3339();
        let entry = KnownHostEntry {
            id: id.clone(),
            host: norm_host,
            algorithm: algorithm.to_string(),
            fingerprint: fingerprint.to_string(),
            first_seen_at: now.clone(),
            last_seen_at: now,
        };
        next.insert(id, entry.clone());
        write_json_atomic(&self.path, &next)?;
        *guard = next;
        Ok(entry)
    }

    /// Updates `last_seen_at` and upgrades a matching legacy v1 entry into a persisted algorithm-specific entry.
    pub fn touch_last_seen(&self, host: &str, algorithm: &str) {
        let norm_host = Self::normalize_host(host);
        let mut guard = self.entries.write();
        let id = Self::make_key(&norm_host, algorithm);
        let now = Utc::now().to_rfc3339();

        if let Some(slot) = guard.get_mut(&id) {
            slot.last_seen_at = now;
            return;
        }

        // Upgrade legacy entry to algorithm-specific key cleanly on disk.
        let legacy_id = Self::make_key(&norm_host, "legacy");
        if let Some(legacy) = guard.get(&legacy_id).cloned() {
            let mut next = guard.clone();
            next.remove(&legacy_id);
            next.insert(
                id.clone(),
                KnownHostEntry {
                    id,
                    host: norm_host,
                    algorithm: algorithm.to_string(),
                    fingerprint: legacy.fingerprint,
                    first_seen_at: legacy.first_seen_at,
                    last_seen_at: now,
                },
            );
            if write_json_atomic(&self.path, &next).is_ok() {
                *guard = next;
            }
        }
    }

    pub fn list(&self) -> Vec<KnownHostEntry> {
        let mut list: Vec<KnownHostEntry> = self.entries.read().values().cloned().collect();
        list.sort_by(|a, b| a.host.cmp(&b.host).then(a.algorithm.cmp(&b.algorithm)));
        list
    }

    pub fn forget(&self, id: &str) -> CoreResult<bool> {
        let mut guard = self.entries.write();
        if !guard.contains_key(id) {
            // Also allow forgetting by host prefix `[host]:port` (case-insensitive).
            let norm = Self::normalize_host(id);
            let matching: Vec<String> = guard
                .iter()
                .filter(|(_, e)| e.host == norm)
                .map(|(k, _)| k.clone())
                .collect();
            if matching.is_empty() {
                return Ok(false);
            }
            let mut next = guard.clone();
            for k in matching {
                next.remove(&k);
            }
            write_json_atomic(&self.path, &next)?;
            *guard = next;
            return Ok(true);
        }

        let mut next = guard.clone();
        next.remove(id);
        write_json_atomic(&self.path, &next)?;
        *guard = next;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn detects_algorithm_substitution_mitm_and_normalizes_host_case() {
        let dir = TempDir::new().unwrap();
        let store = KnownHostsStore::open(dir.path()).unwrap();

        let host = KnownHostsStore::normalize_host("Prod.Example.COM:22");
        assert_eq!(host, "prod.example.com:22");

        // Initially unknown
        assert_eq!(
            store.verify(&host, "ssh-ed25519", "SHA256:aaa111"),
            HostKeyStatus::Unknown
        );

        // Pin Ed25519 key
        store
            .trust("PROD.EXAMPLE.COM:22", "ssh-ed25519", "SHA256:aaa111")
            .unwrap();

        // Exact match with different casing succeeds
        assert_eq!(
            store.verify("prod.example.com:22", "ssh-ed25519", "SHA256:aaa111"),
            HostKeyStatus::Trusted
        );
        assert_eq!(
            store.known_algorithms_for_host("PROD.EXAMPLE.COM:22"),
            vec!["ssh-ed25519".to_string()]
        );

        // Algorithm substitution (presenting ecdsa when ed25519 is pinned) MUST be Mismatch!
        match store.verify(
            "prod.example.com:22",
            "ecdsa-sha2-nistp256",
            "SHA256:evil999",
        ) {
            HostKeyStatus::Mismatch { expected, actual } => {
                assert!(expected.contains("SHA256:aaa111"));
                assert!(expected.contains("ssh-ed25519"));
                assert_eq!(actual, "SHA256:evil999");
            }
            other => panic!("expected HostKeyStatus::Mismatch, got {other:?}"),
        }

        // Replacing host key with a new algorithm MUST remove stale old algorithm entries!
        store
            .replace_host(
                "prod.example.com:22",
                "ecdsa-sha2-nistp256",
                "SHA256:new222",
            )
            .unwrap();
        assert_eq!(
            store.known_algorithms_for_host("prod.example.com:22"),
            vec!["ecdsa-sha2-nistp256".to_string()]
        );
        assert_eq!(
            store.verify(
                "prod.example.com:22",
                "ecdsa-sha2-nistp256",
                "SHA256:new222"
            ),
            HostKeyStatus::Trusted
        );
        assert!(matches!(
            store.verify("prod.example.com:22", "ssh-ed25519", "SHA256:aaa111"),
            HostKeyStatus::Mismatch { .. }
        ));
    }
}
