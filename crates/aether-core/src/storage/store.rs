use crate::error::CoreResult;
use crate::models::{AppSettings, Snippet, StoredHost, StoredSshKey};
use crate::storage::atomic::{read_json_or_default, write_json_atomic};
use chrono::Utc;
use parking_lot::RwLock;
use std::fs;
use std::path::{Path, PathBuf};

/// Crash-safe atomic persistence store for hosts, encrypted keys, snippets, and user settings.
/// Disk write ALWAYS completes and fsyncs BEFORE in-memory state is updated so memory never diverges.
pub struct DataStore {
    data_dir: PathBuf,
    hosts: RwLock<Vec<StoredHost>>,
    keys: RwLock<Vec<StoredSshKey>>,
    snippets: RwLock<Vec<Snippet>>,
    settings: RwLock<AppSettings>,
}

impl DataStore {
    pub fn open(data_dir: &Path) -> CoreResult<Self> {
        fs::create_dir_all(data_dir)?;
        let hosts: Vec<StoredHost> = read_json_or_default(&data_dir.join("hosts.json"), false)?;
        let keys: Vec<StoredSshKey> = read_json_or_default(&data_dir.join("keys.json"), false)?;
        let snippets: Vec<Snippet> = read_json_or_default(&data_dir.join("snippets.json"), true)?;
        let settings: AppSettings = read_json_or_default(&data_dir.join("settings.json"), true)?;

        Ok(Self {
            data_dir: data_dir.to_path_buf(),
            hosts: RwLock::new(hosts),
            keys: RwLock::new(keys),
            snippets: RwLock::new(snippets),
            settings: RwLock::new(settings),
        })
    }

    pub fn list_hosts(&self) -> Vec<StoredHost> {
        self.hosts.read().clone()
    }

    pub fn get_host(&self, id: &str) -> Option<StoredHost> {
        self.hosts.read().iter().find(|h| h.id == id).cloned()
    }

    pub fn save_host(&self, host: StoredHost) -> CoreResult<StoredHost> {
        let mut guard = self.hosts.write();
        let mut next = guard.clone();
        if let Some(slot) = next.iter_mut().find(|h| h.id == host.id) {
            *slot = host.clone();
        } else {
            next.insert(0, host.clone());
        }
        write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
        *guard = next;
        Ok(host)
    }

    /// Saves a batch of hosts in a single atomic disk write (O(N) instead of O(N^2)).
    pub fn save_hosts_batch(&self, items: Vec<StoredHost>) -> CoreResult<Vec<StoredHost>> {
        if items.is_empty() {
            return Ok(Vec::new());
        }
        let mut guard = self.hosts.write();
        let mut next = guard.clone();
        for host in items.iter().rev() {
            if let Some(slot) = next.iter_mut().find(|h| h.id == host.id) {
                *slot = host.clone();
            } else {
                next.insert(0, host.clone());
            }
        }
        write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
        *guard = next;
        Ok(items)
    }

    pub fn touch_host_connected(&self, id: &str) -> CoreResult<()> {
        let mut guard = self.hosts.write();
        if !guard.iter().any(|h| h.id == id) {
            return Ok(());
        }
        let mut next = guard.clone();
        if let Some(slot) = next.iter_mut().find(|h| h.id == id) {
            slot.last_connected_at = Some(Utc::now().to_rfc3339());
        }
        write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
        *guard = next;
        Ok(())
    }

    pub fn set_host_detected_os(
        &self,
        id: &str,
        expected_hostname: &str,
        expected_port: u16,
        detected_os: &str,
    ) -> CoreResult<Option<StoredHost>> {
        let detected_os = detected_os.trim();
        if detected_os.is_empty() {
            return Ok(None);
        }

        let mut guard = self.hosts.write();
        let Some(existing) = guard
            .iter()
            .find(|h| h.id == id && h.hostname == expected_hostname && h.port == expected_port)
        else {
            return Ok(None);
        };
        if existing.detected_os.as_deref() == Some(detected_os) {
            return Ok(Some(existing.clone()));
        }

        let mut next = guard.clone();
        let Some(slot) = next
            .iter_mut()
            .find(|h| h.id == id && h.hostname == expected_hostname && h.port == expected_port)
        else {
            return Ok(None);
        };
        slot.detected_os = Some(detected_os.to_string());
        let saved = slot.clone();
        write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
        *guard = next;
        Ok(Some(saved))
    }

    pub fn delete_host(&self, id: &str) -> CoreResult<bool> {
        let mut guard = self.hosts.write();
        if !guard.iter().any(|h| h.id == id) {
            return Ok(false);
        }
        let mut next = guard.clone();
        next.retain(|h| h.id != id);
        // Also clear jump_host_id references pointing at the deleted host.
        for h in &mut next {
            if h.proxy.jump_host_id.as_deref() == Some(id) {
                h.proxy.jump_host_id = None;
            }
        }
        write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
        *guard = next;
        Ok(true)
    }

    /// Clears dangling `key_id` references across all hosts when a key is deleted.
    pub fn clear_key_references(&self, key_id: &str) -> CoreResult<usize> {
        let mut guard = self.hosts.write();
        let mut next = guard.clone();
        let mut cleared = 0usize;
        for h in &mut next {
            if h.key_id.as_deref() == Some(key_id) {
                h.key_id = None;
                cleared += 1;
            }
        }
        if cleared > 0 {
            write_json_atomic(&self.data_dir.join("hosts.json"), &next)?;
            *guard = next;
        }
        Ok(cleared)
    }

    pub fn list_keys(&self) -> Vec<StoredSshKey> {
        self.keys.read().clone()
    }

    pub fn get_key(&self, id: &str) -> Option<StoredSshKey> {
        self.keys.read().iter().find(|k| k.id == id).cloned()
    }

    pub fn save_key(&self, key: StoredSshKey) -> CoreResult<StoredSshKey> {
        let mut guard = self.keys.write();
        let mut next = guard.clone();
        if let Some(slot) = next.iter_mut().find(|k| k.id == key.id) {
            *slot = key.clone();
        } else {
            next.insert(0, key.clone());
        }
        write_json_atomic(&self.data_dir.join("keys.json"), &next)?;
        *guard = next;
        Ok(key)
    }

    pub fn save_keys_batch(&self, items: Vec<StoredSshKey>) -> CoreResult<Vec<StoredSshKey>> {
        if items.is_empty() {
            return Ok(Vec::new());
        }
        let mut guard = self.keys.write();
        let mut next = guard.clone();
        for key in items.iter().rev() {
            if let Some(slot) = next.iter_mut().find(|k| k.id == key.id) {
                *slot = key.clone();
            } else {
                next.insert(0, key.clone());
            }
        }
        write_json_atomic(&self.data_dir.join("keys.json"), &next)?;
        *guard = next;
        Ok(items)
    }

    pub fn delete_key(&self, id: &str) -> CoreResult<bool> {
        let mut guard = self.keys.write();
        if !guard.iter().any(|k| k.id == id) {
            return Ok(false);
        }
        let mut next = guard.clone();
        next.retain(|k| k.id != id);
        write_json_atomic(&self.data_dir.join("keys.json"), &next)?;
        *guard = next;
        Ok(true)
    }

    /* ============================= Snippets ============================= */

    pub fn list_snippets(&self) -> Vec<Snippet> {
        self.snippets.read().clone()
    }

    pub fn get_snippet(&self, id: &str) -> Option<Snippet> {
        self.snippets.read().iter().find(|s| s.id == id).cloned()
    }

    pub fn save_snippet(&self, snippet: Snippet) -> CoreResult<Snippet> {
        let mut guard = self.snippets.write();
        let mut next = guard.clone();
        if let Some(slot) = next.iter_mut().find(|s| s.id == snippet.id) {
            *slot = snippet.clone();
        } else {
            next.insert(0, snippet.clone());
        }
        write_json_atomic(&self.data_dir.join("snippets.json"), &next)?;
        *guard = next;
        Ok(snippet)
    }

    pub fn save_snippets_batch(&self, items: Vec<Snippet>) -> CoreResult<Vec<Snippet>> {
        if items.is_empty() {
            return Ok(Vec::new());
        }
        let mut guard = self.snippets.write();
        let mut next = guard.clone();
        for item in items.iter().rev() {
            if let Some(slot) = next.iter_mut().find(|s| s.id == item.id) {
                *slot = item.clone();
            } else {
                next.insert(0, item.clone());
            }
        }
        write_json_atomic(&self.data_dir.join("snippets.json"), &next)?;
        *guard = next;
        Ok(items)
    }

    pub fn delete_snippet(&self, id: &str) -> CoreResult<bool> {
        let mut guard = self.snippets.write();
        if !guard.iter().any(|s| s.id == id) {
            return Ok(false);
        }
        let mut next = guard.clone();
        next.retain(|s| s.id != id);
        write_json_atomic(&self.data_dir.join("snippets.json"), &next)?;
        *guard = next;
        Ok(true)
    }

    /* ============================= Settings ============================= */

    pub fn get_settings(&self) -> AppSettings {
        self.settings.read().clone()
    }

    pub(crate) fn allow_remote_geo_lookup(&self) -> bool {
        self.settings.read().allow_remote_geo_lookup
    }

    pub fn save_settings(&self, next: AppSettings) -> CoreResult<AppSettings> {
        let mut guard = self.settings.write();
        write_json_atomic(&self.data_dir.join("settings.json"), &next)?;
        *guard = next.clone();
        Ok(next)
    }

    /// Canonical OpenSSH `~/.ssh/config` parser delegated to `storage::openssh_config`.
    pub fn parse_openssh_config(&self, raw: &str) -> Vec<StoredHost> {
        let keepalive = self.settings.read().default_keepalive_secs;
        crate::storage::openssh_config::parse_openssh_to_stored_hosts(raw, keepalive)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn detected_os_persists_and_legacy_hosts_still_load() {
        let dir = TempDir::new().unwrap();
        let store = DataStore::open(dir.path()).unwrap();
        let mut hosts =
            store.parse_openssh_config("Host production\n  HostName 192.0.2.5\n  User root\n");
        let host_id = hosts[0].id.clone();
        store.save_hosts_batch(hosts.clone()).unwrap();
        store
            .set_host_detected_os(&host_id, "192.0.2.5", 22, "Ubuntu 24.04 LTS")
            .unwrap();
        drop(store);

        let reopened = DataStore::open(dir.path()).unwrap();
        assert_eq!(
            reopened.get_host(&host_id).unwrap().detected_os.as_deref(),
            Some("Ubuntu 24.04 LTS")
        );

        hosts[0].detected_os = None;
        let mut legacy = serde_json::to_value(&hosts).unwrap();
        legacy[0].as_object_mut().unwrap().remove("detectedOs");
        std::fs::write(
            dir.path().join("hosts.json"),
            serde_json::to_vec(&legacy).unwrap(),
        )
        .unwrap();
        let legacy_store = DataStore::open(dir.path()).unwrap();
        assert_eq!(legacy_store.get_host(&host_id).unwrap().detected_os, None);
    }

    #[test]
    fn detected_os_does_not_apply_to_a_host_with_a_changed_address() {
        let dir = TempDir::new().unwrap();
        let store = DataStore::open(dir.path()).unwrap();
        let hosts =
            store.parse_openssh_config("Host production\n  HostName 192.0.2.5\n  User root\n");
        let host_id = hosts[0].id.clone();
        store.save_hosts_batch(hosts).unwrap();

        assert!(
            store
                .set_host_detected_os(&host_id, "192.0.2.6", 22, "Ubuntu 24.04 LTS")
                .unwrap()
                .is_none()
        );
        assert_eq!(store.get_host(&host_id).unwrap().detected_os, None);
    }
}
