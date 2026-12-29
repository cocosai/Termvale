use aether_core::AppCore;
use aether_core::crypto::SecretVault;
use aether_core::models::{
    AuthType, ConnectRequest, GeoStatus, HostUpsertRequest, KeyAlgorithm, KeyGenerateRequest,
    KeyImportRequest, KeyUpdateMode, KeyUpdateRequest, LogCategory, LogLevel, SessionStreamEvent,
    TransferStatus, TunnelCreateRequest, TunnelDirection, TunnelInfo,
};
use aether_core::storage::{HostKeyStatus, KnownHostsStore};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use tempfile::TempDir;
use tokio::sync::Mutex;

#[test]
fn wallpaper_layout_survives_reopening_settings() {
    use aether_core::models::BackgroundMode;
    use aether_core::storage::DataStore;

    let dir = TempDir::new().unwrap();
    let store = DataStore::open(dir.path()).unwrap();
    let mut settings = store.get_settings();
    let appearance = &mut settings.appearance;
    appearance.background_image_path = Some("lake.png".into());
    appearance.background_mode = BackgroundMode::Contain;
    appearance.background_zoom = 135;
    appearance.background_offset_x = 0.9;
    appearance.background_offset_y = -8.5;
    store.save_settings(settings).unwrap();
    drop(store);

    let reopened = DataStore::open(dir.path()).unwrap();
    let saved = reopened.get_settings().appearance;
    assert_eq!(saved.background_image_path.as_deref(), Some("lake.png"));
    assert_eq!(saved.background_mode, BackgroundMode::Contain);
    assert_eq!(saved.background_zoom, 135);
    assert_eq!(saved.background_offset_x, 0.9);
    assert_eq!(saved.background_offset_y, -8.5);
}

#[test]
fn vault_encrypt_decrypt_and_tamper_detection() {
    let dir = TempDir::new().unwrap();
    let vault = SecretVault::open_or_init(dir.path()).unwrap();

    let c1 = vault.encrypt_str("super-secret-password").unwrap();
    let c2 = vault.encrypt_str("super-secret-password").unwrap();
    assert_ne!(
        c1, c2,
        "Fresh random nonces must produce distinct ciphertexts"
    );
    assert_eq!(vault.decrypt_str(&c1).unwrap(), "super-secret-password");
    assert_eq!(vault.decrypt_str(&c2).unwrap(), "super-secret-password");

    // Reopening from disk preserves vault key
    let reopened = SecretVault::open_or_init(dir.path()).unwrap();
    assert_eq!(reopened.decrypt_str(&c1).unwrap(), "super-secret-password");

    // Tampered ciphertext must fail authentication tag check
    let mut tampered = c1.clone();
    tampered.push('A');
    assert!(reopened.decrypt_str(&tampered).is_err());
}

#[test]
fn key_generation_import_and_host_config_parsing() {
    let dir = TempDir::new().unwrap();
    let core = AppCore::init(dir.path().to_path_buf()).unwrap();

    // Generate Ed25519 with passphrase
    let ed = core
        .generate_key(KeyGenerateRequest {
            name: "Dev Ed25519".into(),
            algorithm: KeyAlgorithm::Ed25519,
            passphrase: Some("pass123!".into()),
            comment: Some("dev@aether".into()),
        })
        .unwrap();
    assert!(ed.public_key.starts_with("ssh-ed25519 "));
    assert!(ed.fingerprint.starts_with("SHA256:"));
    assert!(ed.has_passphrase);

    // Generate ECDSA P-256
    let ecdsa = core
        .generate_key(KeyGenerateRequest {
            name: "Staging ECDSA".into(),
            algorithm: KeyAlgorithm::EcdsaP256,
            passphrase: None,
            comment: None,
        })
        .unwrap();
    assert!(ecdsa.public_key.starts_with("ecdsa-sha2-nistp256 "));
    assert!(!ecdsa.has_passphrase);

    // Verify unlocking stored encrypted key works
    let stored = core.store.get_key(&ed.id).unwrap();
    let unlocked = aether_core::keys::KeyManager::unlock(&stored, &core.vault).unwrap();
    assert_eq!(unlocked.public_key().to_openssh().unwrap(), ed.public_key);

    // Verify importing PEM roundtrips
    let raw_pem = core
        .vault
        .decrypt_str(&stored.encrypted_private_key)
        .unwrap();
    let imported = core
        .import_key(KeyImportRequest {
            name: "Re-imported".into(),
            private_key_pem: raw_pem,
            passphrase: Some("pass123!".into()),
        })
        .unwrap();
    assert_eq!(imported.fingerprint, ed.fingerprint);

    // Update key metadata & clear passphrase while preserving ID
    let renamed = core
        .update_key(KeyUpdateRequest {
            id: ed.id.clone(),
            name: "Prod Ed25519".into(),
            comment: Some("ops@aether".into()),
            mode: KeyUpdateMode::MetadataOnly,
            algorithm: None,
            private_key_pem: None,
            file_path: None,
            passphrase: None,
            update_passphrase: true,
        })
        .unwrap();
    assert_eq!(renamed.id, ed.id);
    assert_eq!(renamed.name, "Prod Ed25519");
    assert_eq!(renamed.fingerprint, ed.fingerprint);
    assert!(!renamed.has_passphrase);

    // Switch algorithm in-place (preserving ID so linked hosts remain valid)
    let switched = core
        .update_key(KeyUpdateRequest {
            id: ed.id.clone(),
            name: "Prod ECDSA".into(),
            comment: None,
            mode: KeyUpdateMode::Regenerate,
            algorithm: Some(KeyAlgorithm::EcdsaP256),
            private_key_pem: None,
            file_path: None,
            passphrase: None,
            update_passphrase: false,
        })
        .unwrap();
    assert_eq!(switched.id, ed.id);
    assert_eq!(switched.algorithm, KeyAlgorithm::EcdsaP256);
    assert_ne!(switched.fingerprint, ed.fingerprint);

    // Host upsert + password secrecy + clear_password + proxy persistence + key unlinking
    let host = core
        .upsert_host(HostUpsertRequest {
            id: None,
            name: "Prod Box".into(),
            hostname: "10.0.0.5".into(),
            port: 2222,
            username: "deploy".into(),
            auth_type: AuthType::Password,
            password: Some("my-secret".into()),
            clear_password: false,
            key_id: None,
            identity_file: None,
            proxy: None,
            group: "Production".into(),
            tags: vec!["api".into(), "linux".into()],
            color: "#6c72ff".into(),
            keepalive_secs: 30,
            notes: "Main node".into(),
        })
        .unwrap();
    assert!(host.has_password);
    assert_eq!(core.list_hosts().len(), 1);

    // Clearing password explicitly works
    let host_cleared = core
        .upsert_host(HostUpsertRequest {
            id: Some(host.id.clone()),
            name: "Prod Box".into(),
            hostname: "10.0.0.5".into(),
            port: 2222,
            username: "deploy".into(),
            auth_type: AuthType::Key,
            password: None,
            clear_password: true,
            key_id: Some(switched.id.clone()),
            identity_file: None,
            proxy: None,
            group: "Production".into(),
            tags: vec!["api".into()],
            color: "#6c72ff".into(),
            keepalive_secs: 30,
            notes: "Main node".into(),
        })
        .unwrap();
    assert!(!host_cleared.has_password);
    assert_eq!(host_cleared.key_id.as_deref(), Some(switched.id.as_str()));

    // Deleting a key unlinks referencing hosts cleanly
    core.delete_key(&switched.id).unwrap();
    assert_eq!(core.list_hosts()[0].key_id, None);

    // Snippets CRUD
    let snip = core
        .upsert_snippet(aether_core::models::SnippetUpsertRequest {
            id: None,
            name: "Disk Usage".into(),
            command: "df -h".into(),
            category: "Ops".into(),
            description: "Check mount usage".into(),
            auto_enter: true,
        })
        .unwrap();
    assert_eq!(core.list_snippets().len(), 1);
    assert!(core.delete_snippet(&snip.id).unwrap());
    assert!(core.list_snippets().is_empty());

    // Encrypted backup export & restore into a fresh data_dir
    let backup_blob = core.export_encrypted_backup("super-strong-pass").unwrap();
    let restore_dir = TempDir::new().unwrap();
    let restored_core = AppCore::init(restore_dir.path().to_path_buf()).unwrap();
    assert!(
        restored_core
            .import_encrypted_backup("wrong-pass", &backup_blob)
            .is_err()
    );
    let summary = restored_core
        .import_encrypted_backup("super-strong-pass", &backup_blob)
        .unwrap();
    assert_eq!(summary.hosts_imported, 1);
    assert_eq!(summary.keys_imported, 2);

    // Parse ~/.ssh/config sample (including Host * inheritance & Key=Value)
    let sample_cfg = r#"
# Comment line
Host *
    User default-ops
    ServerAliveInterval 60

Host bastion
    HostName=203.0.113.10
    User ops
    Port 2200

Host db-primary
    HostName 10.1.2.3
    User postgres
"#;
    let parsed = core.store.parse_openssh_config(sample_cfg);
    assert_eq!(parsed.len(), 2);
    assert_eq!(parsed[0].name, "bastion");
    assert_eq!(parsed[0].port, 2200);
    assert_eq!(parsed[1].username, "postgres");

    // Interactive KnownHosts TOFU + MITM mismatch + forget
    let kh = KnownHostsStore::open(dir.path()).unwrap();
    assert_eq!(
        kh.verify("[10.0.0.5]:22", "ssh-ed25519", "SHA256:abc"),
        HostKeyStatus::Unknown
    );
    let entry = kh
        .trust("[10.0.0.5]:22", "ssh-ed25519", "SHA256:abc")
        .unwrap();
    assert_eq!(
        kh.verify("[10.0.0.5]:22", "ssh-ed25519", "SHA256:abc"),
        HostKeyStatus::Trusted
    );
    assert!(matches!(
        kh.verify("[10.0.0.5]:22", "ssh-ed25519", "SHA256:evil"),
        HostKeyStatus::Mismatch { .. }
    ));
    assert!(kh.forget(&entry.id).unwrap());
    assert_eq!(
        kh.verify("[10.0.0.5]:22", "ssh-ed25519", "SHA256:abc"),
        HostKeyStatus::Unknown
    );

    // Verify SessionStreamEvent::Data serializes as compact Base64 string instead of JSON int array
    let wire = serde_json::to_string(&SessionStreamEvent::Data(b"hello".to_vec())).unwrap();
    assert!(
        wire.contains("\"aGVsbG8=\""),
        "expected base64 wire payload, got: {wire}"
    );

    // Logs query & export
    let logs = core.list_logs(Some(LogLevel::Info), Some(LogCategory::Keys), None);
    assert!(logs.len() >= 3);
    let export_path = dir.path().join("out.json");
    let count = core.export_logs(&export_path, "json").unwrap();
    assert!(count >= 3);
    assert!(export_path.exists());
}

/* ==================== Real Loopback SSH + PTY + SFTP Server Test ==================== */

mod mock_ssh_server {
    use russh::keys::{Algorithm, PrivateKey, PublicKey};
    use russh::server::{
        Auth, ChannelOpenHandle, Handler, Msg, Server, Session, VerifiedPublicKey,
    };
    use russh::{Channel, ChannelId};
    use russh_sftp::protocol::{
        Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, SftpHandle, Status, StatusCode,
        Version,
    };
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::Arc;
    use tokio::net::{TcpListener, TcpStream};

    #[derive(Clone)]
    pub struct MockServer {
        pub expected_user: String,
        pub expected_pass: String,
        pub allowed_pubkey: PublicKey,
        pub sftp_root: PathBuf,
    }

    impl Server for MockServer {
        type Handler = MockConnHandler;

        fn new_client(&mut self, _: Option<std::net::SocketAddr>) -> Self::Handler {
            MockConnHandler {
                expected_user: self.expected_user.clone(),
                expected_pass: self.expected_pass.clone(),
                allowed_pubkey: self.allowed_pubkey.clone(),
                sftp_root: self.sftp_root.clone(),
                channels: HashMap::new(),
                pty_channel: None,
                reject_first_stop: true,
                geo_requests: 0,
            }
        }
    }

    pub struct MockConnHandler {
        expected_user: String,
        expected_pass: String,
        allowed_pubkey: PublicKey,
        sftp_root: PathBuf,
        channels: HashMap<ChannelId, Channel<Msg>>,
        pty_channel: Option<ChannelId>,
        reject_first_stop: bool,
        geo_requests: usize,
    }

    impl Handler for MockConnHandler {
        type Error = russh::Error;

        async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
            if user == self.expected_user && password == self.expected_pass {
                Ok(Auth::Accept)
            } else {
                Ok(Auth::reject())
            }
        }

        async fn auth_publickey(
            &mut self,
            user: &str,
            public_key: VerifiedPublicKey<'_>,
        ) -> Result<Auth, Self::Error> {
            if user == self.expected_user
                && public_key.public_key.key_data() == self.allowed_pubkey.key_data()
            {
                Ok(Auth::Accept)
            } else {
                Ok(Auth::reject())
            }
        }

        async fn channel_open_session(
            &mut self,
            channel: Channel<Msg>,
            reply: ChannelOpenHandle,
            _session: &mut Session,
        ) -> Result<(), Self::Error> {
            self.channels.insert(channel.id(), channel);
            reply.accept().await;
            Ok(())
        }

        async fn pty_request(
            &mut self,
            channel: ChannelId,
            _term: &str,
            _col_width: u32,
            _row_height: u32,
            _pix_width: u32,
            _pix_height: u32,
            _modes: &[(russh::Pty, u32)],
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            session.channel_success(channel)?;
            Ok(())
        }

        async fn shell_request(
            &mut self,
            channel: ChannelId,
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            self.pty_channel = Some(channel);
            session.channel_success(channel)?;
            session.data(channel, b"WELCOME-AETHER\r\n".as_slice())?;
            Ok(())
        }

        async fn exec_request(
            &mut self,
            channel: ChannelId,
            data: &[u8],
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            let cmd = String::from_utf8_lossy(data);
            let output = if cmd.contains("ipinfo.io") {
                self.geo_requests += 1;
                r#"{"ip":"54.248.10.22","country":"JP","city":"Tokyo","org":"Test ISP"}"#.into()
            } else if cmd.contains("===HOST===") {
                format!("===HOST===\ngeo-requests-{}\n", self.geo_requests)
            } else {
                String::new()
            };
            session.channel_success(channel)?;
            if !output.is_empty() {
                session.data(channel, output.into_bytes())?;
            }
            session.exit_status_request(channel, 0)?;
            session.eof(channel)?;
            session.close(channel)?;
            self.channels.remove(&channel);
            Ok(())
        }

        async fn channel_open_direct_tcpip(
            &mut self,
            channel: Channel<Msg>,
            host: &str,
            port: u32,
            _: &str,
            _: u32,
            reply: ChannelOpenHandle,
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            if host != "127.0.0.1" {
                return Ok(());
            }
            let mut tcp = TcpStream::connect(("127.0.0.1", port as u16)).await?;
            reply.accept().await;
            tokio::spawn(async move {
                let mut stream = channel.into_stream();
                let _ = tokio::io::copy_bidirectional(&mut tcp, &mut stream).await;
            });
            Ok(())
        }

        async fn tcpip_forward(
            &mut self,
            address: &str,
            port: &mut u32,
            session: &mut Session,
        ) -> Result<bool, Self::Error> {
            if address != "127.0.0.1" || *port != 0 {
                return Ok(false);
            }
            let listener = TcpListener::bind("127.0.0.1:0").await?;
            let allocated = u32::from(listener.local_addr()?.port());
            *port = allocated;
            let handle = session.handle();
            tokio::spawn(async move {
                let (mut tcp, peer) = listener.accept().await.unwrap();
                let channel = handle
                    .channel_open_forwarded_tcpip(
                        "127.0.0.1",
                        allocated,
                        peer.ip().to_string(),
                        u32::from(peer.port()),
                    )
                    .await
                    .unwrap();
                let mut stream = channel.into_stream();
                let _ = tokio::io::copy_bidirectional(&mut tcp, &mut stream).await;
            });
            Ok(true)
        }

        async fn cancel_tcpip_forward(
            &mut self,
            _: &str,
            _: u32,
            _: &mut Session,
        ) -> Result<bool, Self::Error> {
            Ok(!std::mem::take(&mut self.reject_first_stop))
        }

        async fn data(
            &mut self,
            channel: ChannelId,
            data: &[u8],
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            // Only echo on the interactive PTY channel; leave SFTP channel stream untouched.
            if self.pty_channel == Some(channel) {
                let mut reply = b"ECHO:".to_vec();
                reply.extend_from_slice(data);
                session.data(channel, reply)?;
            }
            Ok(())
        }

        async fn subsystem_request(
            &mut self,
            channel_id: ChannelId,
            name: &str,
            session: &mut Session,
        ) -> Result<(), Self::Error> {
            if name == "sftp"
                && let Some(ch) = self.channels.remove(&channel_id)
            {
                session.channel_success(channel_id)?;
                let root = self.sftp_root.clone();
                tokio::spawn(async move {
                    let handler = SimpleSftpServer::new(root);
                    russh_sftp::server::run(ch.into_stream(), handler).await;
                });
            }
            Ok(())
        }
    }

    struct SimpleSftpServer {
        root: PathBuf,
        next_handle: u64,
        dirs_done: HashMap<String, bool>,
        open_files: HashMap<String, PathBuf>,
    }

    impl SimpleSftpServer {
        fn new(root: PathBuf) -> Self {
            Self {
                root,
                next_handle: 1,
                dirs_done: HashMap::new(),
                open_files: HashMap::new(),
            }
        }

        fn alloc_handle(&mut self) -> String {
            let h = format!("h{}", self.next_handle);
            self.next_handle += 1;
            h
        }

        fn resolve(&self, p: &str) -> PathBuf {
            let trimmed = p.trim_start_matches('/');
            if trimmed.is_empty() || trimmed == "." {
                self.root.clone()
            } else {
                self.root.join(trimmed)
            }
        }
    }

    impl russh_sftp::server::Handler for SimpleSftpServer {
        type Error = StatusCode;

        fn unimplemented(&self) -> Self::Error {
            StatusCode::OpUnsupported
        }

        async fn init(
            &mut self,
            _version: u32,
            _extensions: HashMap<String, String>,
        ) -> Result<Version, Self::Error> {
            Ok(Version::new())
        }

        async fn realpath(&mut self, id: u32, path: String) -> Result<Name, Self::Error> {
            let normalized = if path == "." || path.is_empty() {
                "/".to_string()
            } else if path.starts_with('/') {
                path
            } else {
                format!("/{path}")
            };
            Ok(Name {
                id,
                files: vec![File::dummy(normalized)],
            })
        }

        async fn opendir(&mut self, id: u32, path: String) -> Result<Handle, Self::Error> {
            let h = self.alloc_handle();
            self.open_files.insert(h.clone(), self.resolve(&path));
            self.dirs_done.insert(h.clone(), false);
            Ok(Handle {
                id,
                handle: h.into(),
            })
        }

        async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, Self::Error> {
            let h = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            if *self.dirs_done.get(&h).unwrap_or(&true) {
                return Err(StatusCode::Eof);
            }
            self.dirs_done.insert(h.clone(), true);
            let dir = self.open_files.get(&h).ok_or(StatusCode::Failure)?;
            let mut files = Vec::new();
            for entry in std::fs::read_dir(dir).map_err(|_| StatusCode::NoSuchFile)? {
                let Ok(e) = entry else { continue };
                let meta = e.metadata().map_err(|_| StatusCode::Failure)?;
                let mut attrs = FileAttributes::empty();
                attrs.size = Some(meta.len());
                if meta.is_dir() {
                    attrs.set_dir(true);
                } else {
                    attrs.set_regular(true);
                }
                files.push(File::new(
                    e.file_name().to_string_lossy().into_owned(),
                    attrs,
                ));
            }
            Ok(Name { id, files })
        }

        async fn open(
            &mut self,
            id: u32,
            filename: String,
            pflags: OpenFlags,
            _attrs: FileAttributes,
        ) -> Result<Handle, Self::Error> {
            let path = self.resolve(&filename);
            if pflags.contains(OpenFlags::CREATE) || pflags.contains(OpenFlags::TRUNCATE) {
                std::fs::write(&path, b"").map_err(|_| StatusCode::Failure)?;
            } else if !path.exists() {
                return Err(StatusCode::NoSuchFile);
            }
            let h = self.alloc_handle();
            self.open_files.insert(h.clone(), path);
            Ok(Handle {
                id,
                handle: h.into(),
            })
        }

        async fn read(
            &mut self,
            id: u32,
            handle: SftpHandle,
            offset: u64,
            len: u32,
        ) -> Result<Data, Self::Error> {
            let h = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let path = self.open_files.get(&h).ok_or(StatusCode::Failure)?;
            let bytes = std::fs::read(path).map_err(|_| StatusCode::Failure)?;
            let start = offset as usize;
            if start >= bytes.len() {
                return Err(StatusCode::Eof);
            }
            let end = (start + len as usize).min(bytes.len());
            Ok(Data {
                id,
                data: bytes[start..end].to_vec(),
            })
        }

        async fn write(
            &mut self,
            id: u32,
            handle: SftpHandle,
            offset: u64,
            data: Vec<u8>,
        ) -> Result<Status, Self::Error> {
            use std::io::{Seek, SeekFrom, Write};
            let h = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            let path = self.open_files.get(&h).ok_or(StatusCode::Failure)?;
            let mut f = std::fs::OpenOptions::new()
                .create(true)
                .truncate(false)
                .write(true)
                .open(path)
                .map_err(|_| StatusCode::Failure)?;
            f.seek(SeekFrom::Start(offset))
                .map_err(|_| StatusCode::Failure)?;
            f.write_all(&data).map_err(|_| StatusCode::Failure)?;
            Ok(Status {
                id,
                status_code: StatusCode::Ok,
                error_message: String::new(),
                language_tag: "en".into(),
            })
        }

        async fn close(&mut self, id: u32, handle: SftpHandle) -> Result<Status, Self::Error> {
            let h = String::from_utf8_lossy(handle.as_bytes()).into_owned();
            self.open_files.remove(&h);
            self.dirs_done.remove(&h);
            Ok(Status {
                id,
                status_code: StatusCode::Ok,
                error_message: String::new(),
                language_tag: "en".into(),
            })
        }

        async fn stat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
            let p = self.resolve(&path);
            let meta = std::fs::metadata(&p).map_err(|_| StatusCode::NoSuchFile)?;
            let mut attrs = FileAttributes::empty();
            attrs.size = Some(meta.len());
            if meta.is_dir() {
                attrs.set_dir(true);
            } else {
                attrs.set_regular(true);
            }
            Ok(Attrs { id, attrs })
        }

        async fn lstat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
            let p = self.resolve(&path);
            let meta = std::fs::symlink_metadata(&p).map_err(|_| StatusCode::NoSuchFile)?;
            let mut attrs = FileAttributes::empty();
            attrs.size = Some(meta.len());
            if meta.file_type().is_symlink() {
                attrs.set_symlink(true);
            } else if meta.is_dir() {
                attrs.set_dir(true);
            } else {
                attrs.set_regular(true);
            }
            Ok(Attrs { id, attrs })
        }

        async fn mkdir(
            &mut self,
            id: u32,
            path: String,
            _attrs: FileAttributes,
        ) -> Result<Status, Self::Error> {
            std::fs::create_dir_all(self.resolve(&path)).map_err(|_| StatusCode::Failure)?;
            Ok(Status {
                id,
                status_code: StatusCode::Ok,
                error_message: String::new(),
                language_tag: "en".into(),
            })
        }

        async fn rename(
            &mut self,
            id: u32,
            oldpath: String,
            newpath: String,
        ) -> Result<Status, Self::Error> {
            std::fs::rename(self.resolve(&oldpath), self.resolve(&newpath))
                .map_err(|_| StatusCode::Failure)?;
            Ok(Status {
                id,
                status_code: StatusCode::Ok,
                error_message: String::new(),
                language_tag: "en".into(),
            })
        }

        async fn remove(&mut self, id: u32, filename: String) -> Result<Status, Self::Error> {
            std::fs::remove_file(self.resolve(&filename)).map_err(|_| StatusCode::NoSuchFile)?;
            Ok(Status {
                id,
                status_code: StatusCode::Ok,
                error_message: String::new(),
                language_tag: "en".into(),
            })
        }
    }

    pub async fn spawn_server(
        user: &str,
        pass: &str,
        allowed_pubkey: PublicKey,
        sftp_root: PathBuf,
    ) -> std::net::SocketAddr {
        let mut rng = rand::rng();
        let host_key = PrivateKey::random(&mut rng, Algorithm::Ed25519).unwrap();

        let config = Arc::new(russh::server::Config {
            keys: vec![host_key],
            ..Default::default()
        });

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let mut server = MockServer {
            expected_user: user.to_string(),
            expected_pass: pass.to_string(),
            allowed_pubkey,
            sftp_root,
        };

        tokio::spawn(async move {
            let _ = server.run_on_socket(config, &listener).await;
        });

        addr
    }
}

#[tokio::test]
async fn end_to_end_ssh_pty_and_sftp_roundtrip() {
    let data_dir = TempDir::new().unwrap();
    let remote_root = TempDir::new().unwrap();
    let local_dir = TempDir::new().unwrap();

    let core = AppCore::init(data_dir.path().to_path_buf()).unwrap();

    // Generate an Ed25519 key in the vault and authorize it on the mock server
    let generated = core
        .generate_key(KeyGenerateRequest {
            name: "Loopback Key".into(),
            algorithm: KeyAlgorithm::Ed25519,
            passphrase: None,
            comment: None,
        })
        .unwrap();
    let pubkey = russh::keys::ssh_key::PublicKey::from_openssh(&generated.public_key).unwrap();

    let addr: SocketAddr = mock_ssh_server::spawn_server(
        "tester",
        "secret42",
        pubkey,
        remote_root.path().to_path_buf(),
    )
    .await;

    // 1. Connect via SSH Key Auth & verify PTY I/O
    let received = Arc::new(Mutex::new(Vec::<u8>::new()));
    let recv_clone = Arc::clone(&received);
    let sink: aether_core::ssh::SessionEventSink = Arc::new(move |ev: SessionStreamEvent| {
        if let SessionStreamEvent::Data(bytes) = ev
            && let Ok(mut guard) = recv_clone.try_lock()
        {
            guard.extend_from_slice(&bytes);
        }
    });

    // 1. First connection to unseen host must require interactive fingerprint trust
    let base_req = ConnectRequest {
        host_id: None,
        hostname: Some("127.0.0.1".into()),
        port: Some(addr.port()),
        username: Some("tester".into()),
        auth_type: Some(AuthType::Key),
        password: None,
        key_id: Some(generated.id.clone()),
        identity_file: None,
        key_passphrase: None,
        proxy: None,
        trust_host_key: None,
        replace_host_key: false,
        otp_code: None,
        keepalive_secs: Some(30),
        cols: 100,
        rows: 30,
    };

    let unknown_err = core
        .connect_ssh(base_req.clone(), Arc::clone(&sink))
        .await
        .expect_err("Unseen server host key must prompt for fingerprint trust");
    let server_fp = match unknown_err {
        aether_core::error::CoreError::HostKeyUnknown { fingerprint, .. } => fingerprint,
        other => panic!("expected HostKeyUnknown, got {other:?}"),
    };

    // Reconnect with explicit user-confirmed fingerprint
    let mut trusted_req = base_req;
    trusted_req.trust_host_key = Some(server_fp);
    let info = core
        .connect_ssh(trusted_req, sink)
        .await
        .expect("SSH key auth must succeed after trusting fingerprint");

    core.write_ssh(&info.session_id, b"hello-aether".to_vec())
        .await
        .unwrap();
    core.resize_ssh(&info.session_id, 132, 40).await.unwrap();

    tokio::time::sleep(std::time::Duration::from_millis(120)).await;
    let output = String::from_utf8_lossy(&received.lock().await).to_string();
    assert!(
        output.contains("WELCOME-AETHER") && output.contains("ECHO:hello-aether"),
        "Unexpected PTY output: {output:?}"
    );

    // 2. Test Visual SFTP operations over the SAME multiplexed SSH session!
    core.sftp_mkdir(&info.session_id, "/configs").await.unwrap();
    core.sftp_write_text(&info.session_id, "/configs/app.toml", "mode = 'turbo'\n")
        .await
        .unwrap();
    let read_back = core
        .sftp_read_text(&info.session_id, "/configs/app.toml")
        .await
        .unwrap();
    assert_eq!(read_back, "mode = 'turbo'\n");

    // 3. Test chunked streaming SFTP Upload + Download with live progress callbacks
    let local_src = local_dir.path().join("payload.bin");
    let payload: Vec<u8> = (0..(180 * 1024)).map(|i| (i % 251) as u8).collect();
    std::fs::write(&local_src, &payload).unwrap();

    let statuses = Arc::new(Mutex::new(HashMap::<String, TransferStatus>::new()));
    let st_up = Arc::clone(&statuses);
    let up_id = core
        .sftp_upload(
            &info.session_id,
            local_src.to_str().unwrap(),
            "/payload.bin",
            None,
            Arc::new(move |ev| {
                if let Ok(mut g) = st_up.try_lock() {
                    g.insert(ev.transfer_id, ev.status);
                }
            }),
        )
        .await
        .unwrap();
    assert_eq!(
        statuses.lock().await.get(&up_id),
        Some(&TransferStatus::Completed)
    );

    let listing = core
        .sftp_list_dir(&info.session_id, Some("/"))
        .await
        .unwrap();
    assert!(listing.entries.iter().any(|e| e.name == "payload.bin"));
    assert!(
        listing
            .entries
            .iter()
            .any(|e| e.name == "configs" && e.is_dir)
    );

    let local_dst = local_dir.path().join("downloaded.bin");
    let st_dl = Arc::clone(&statuses);
    let dl_id = core
        .sftp_download(
            &info.session_id,
            "/payload.bin",
            local_dst.to_str().unwrap(),
            None,
            Arc::new(move |ev| {
                if let Ok(mut g) = st_dl.try_lock() {
                    g.insert(ev.transfer_id, ev.status);
                }
            }),
        )
        .await
        .unwrap();
    assert_eq!(
        statuses.lock().await.get(&dl_id),
        Some(&TransferStatus::Completed)
    );
    assert_eq!(std::fs::read(&local_dst).unwrap(), payload);

    // Test recursive remote directory download!
    let local_cfg_dir = local_dir.path().join("downloaded_configs");
    let st_dir = Arc::clone(&statuses);
    let dir_dl_id = core
        .sftp_download(
            &info.session_id,
            "/configs",
            local_cfg_dir.to_str().unwrap(),
            None,
            Arc::new(move |ev| {
                if let Ok(mut g) = st_dir.try_lock() {
                    g.insert(ev.transfer_id, ev.status);
                }
            }),
        )
        .await
        .unwrap();
    assert_eq!(
        statuses.lock().await.get(&dir_dl_id),
        Some(&TransferStatus::Completed)
    );
    assert_eq!(
        std::fs::read_to_string(local_cfg_dir.join("app.toml")).unwrap(),
        "mode = 'turbo'\n"
    );

    // Refuse SFTP download targeting app data_dir or nested paths inside it
    let blocked_file = data_dir.path().join("pwned.bin");
    let blocked_res = core
        .sftp_download(
            &info.session_id,
            "/payload.bin",
            blocked_file.to_str().unwrap(),
            None,
            Arc::new(|_| {}),
        )
        .await;
    assert!(blocked_res.is_err());
    assert!(!blocked_file.exists());

    // Refuse deleting root `/`
    assert!(core.sftp_delete(&info.session_id, "/", true).await.is_err());

    // Rename & Delete via SFTP
    core.sftp_rename(&info.session_id, "/payload.bin", "/moved.bin")
        .await
        .unwrap();
    core.sftp_delete(&info.session_id, "/moved.bin", false)
        .await
        .unwrap();

    verify_monitor_and_tunnels(&core, &info.session_id).await;
    core.disconnect_ssh(&info.session_id).await.unwrap();
    assert!(core.list_sessions().is_empty());
    assert!(core.list_tunnels(None).is_empty());
}

async fn verify_monitor_and_tunnels(core: &AppCore, sid: &str) {
    let offline = core.monitor_snapshot(sid).await.unwrap();
    assert_eq!(offline.geo_status, GeoStatus::Offline);
    assert!(offline.geo_local);
    assert_eq!(offline.hostname, "geo-requests-0");
    assert!(offline.geo_country_code.is_empty());
    let mut settings = core.get_settings();
    settings.allow_remote_geo_lookup = true;
    core.save_settings(settings.clone()).unwrap();
    let first = core.monitor_snapshot(sid).await.unwrap();
    assert_eq!(first.hostname, "geo-requests-0");
    let online = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let snap = core.monitor_snapshot(sid).await.unwrap();
            if snap.geo_status != GeoStatus::Pending {
                break snap;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(online.geo_status, GeoStatus::Online);
    assert!(!online.geo_local);
    assert_eq!(online.geo_country_code, "JP");
    assert_eq!(online.geo_city, "Tokyo");
    assert_eq!(online.geo_isp, "Test ISP");
    assert_eq!(online.public_ip, "54.248.10.22");
    assert_eq!(
        core.monitor_snapshot(sid).await.unwrap().hostname,
        "geo-requests-1"
    );
    settings.allow_remote_geo_lookup = false;
    core.save_settings(settings).unwrap();
    let off = core.monitor_snapshot(sid).await.unwrap();
    assert_eq!(off.geo_status, GeoStatus::Offline);
    assert_eq!(off.public_ip, "127.0.0.1");
    assert!(off.geo_isp.is_empty() && off.geo_city.is_empty());

    let destination = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let request = TunnelCreateRequest {
        session_id: sid.into(),
        direction: TunnelDirection::Remote,
        bind_host: "127.0.0.1".into(),
        bind_port: 0,
        target_host: "127.0.0.1".into(),
        target_port: destination.local_addr().unwrap().port(),
        label: String::new(),
    };
    let remote = core.start_tunnel(request.clone()).await.unwrap();
    assert!(core.stop_tunnel(&remote.id).await.is_err());
    assert_eq!(core.list_tunnels(Some(sid)).len(), 1);
    verify_tunnel_stream(core, &remote, &destination).await;
    assert!(core.stop_tunnel(&remote.id).await.unwrap());
    assert!(!core.stop_tunnel(&remote.id).await.unwrap());
    for direction in [TunnelDirection::Local, TunnelDirection::Dynamic] {
        let tunnel = core
            .start_tunnel(TunnelCreateRequest {
                direction,
                ..request.clone()
            })
            .await
            .unwrap();
        verify_tunnel_stream(core, &tunnel, &destination).await;
    }
    assert_eq!(core.list_tunnels(Some(sid)).len(), 2);
}

async fn verify_tunnel_stream(
    core: &AppCore,
    tunnel: &TunnelInfo,
    destination: &tokio::net::TcpListener,
) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    assert_ne!(tunnel.bind_port, 0);
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        let mut client = if tunnel.direction == TunnelDirection::Dynamic {
            aether_core::ssh::proxy::connect_via_socks5_proxy(
                "127.0.0.1",
                tunnel.bind_port,
                None,
                None,
                "127.0.0.1",
                destination.local_addr().unwrap().port(),
            )
            .await
            .unwrap()
        } else {
            tokio::net::TcpStream::connect(("127.0.0.1", tunnel.bind_port))
                .await
                .unwrap()
        };
        let (mut server, _) = destination.accept().await.unwrap();
        let mut buf = [0; 4];
        client.write_all(b"ping").await.unwrap();
        server.read_exact(&mut buf).await.unwrap();
        assert_eq!(&buf, b"ping");
        server.write_all(b"pong").await.unwrap();
        client.read_exact(&mut buf).await.unwrap();
        assert_eq!(&buf, b"pong");
        let current = || {
            core.list_tunnels(Some(&tunnel.session_id))
                .into_iter()
                .find(|t| t.id == tunnel.id)
                .unwrap()
        };
        let live = current();
        assert_eq!(live.active_connections, 1);
        assert_eq!(
            live.bytes_forwarded, 8,
            "{:?} live traffic",
            tunnel.direction
        );
        drop((client, server));
        while current().active_connections != 0 {
            tokio::task::yield_now().await;
        }
        assert_eq!(current().bytes_forwarded, 8);
    })
    .await
    .unwrap_or_else(|_| panic!("{:?} stream timed out", tunnel.direction));
}

#[test]
fn encrypted_rsa4096_and_ecdsa_keys_preserve_exact_algorithm_and_export_path_guard() {
    let data_dir = TempDir::new().unwrap();
    let export_dir = TempDir::new().unwrap();
    let core = AppCore::init(data_dir.path().to_path_buf()).unwrap();

    // 1. Passphrase-protected RSA-4096 must NOT be mislabeled as RSA-2048!
    let rsa_meta = core
        .generate_key(KeyGenerateRequest {
            name: "Encrypted RSA 4096".into(),
            algorithm: KeyAlgorithm::Rsa4096,
            passphrase: Some("super-secret-pass".into()),
            comment: Some("audit@aether".into()),
        })
        .unwrap();
    assert_eq!(rsa_meta.algorithm, KeyAlgorithm::Rsa4096);
    assert!(rsa_meta.has_passphrase);

    // 2. ECDSA P-384 and P-521 generation roundtrip
    let p384 = core
        .generate_key(KeyGenerateRequest {
            name: "ECDSA 384".into(),
            algorithm: KeyAlgorithm::EcdsaP384,
            passphrase: None,
            comment: None,
        })
        .unwrap();
    assert_eq!(p384.algorithm, KeyAlgorithm::EcdsaP384);

    let p521 = core
        .generate_key(KeyGenerateRequest {
            name: "ECDSA 521".into(),
            algorithm: KeyAlgorithm::EcdsaP521,
            passphrase: None,
            comment: None,
        })
        .unwrap();
    assert_eq!(p521.algorithm, KeyAlgorithm::EcdsaP521);

    // 3. Export path validation rejects writing into app data_dir (including non-existent subdirs!) and disallowed extensions
    let inside_data = data_dir.path().join("leak.json");
    assert!(
        core.validate_user_export_path(&inside_data, &["json"])
            .is_err()
    );
    let inside_nonexistent_subdir = data_dir
        .path()
        .join("new_sub")
        .join("nested")
        .join("leak.json");
    assert!(
        core.validate_user_export_path(&inside_nonexistent_subdir, &["json"])
            .is_err(),
        "non-existent subdir under data_dir must be rejected"
    );
    let forward_slash_sub = std::path::PathBuf::from(format!(
        "{}/nested_fwd/leak.json",
        data_dir.path().to_string_lossy().replace('\\', "/")
    ));
    assert!(
        core.validate_user_export_path(&forward_slash_sub, &["json"])
            .is_err(),
        "forward-slash subdir under data_dir must be rejected"
    );
    let bad_ext = export_dir.path().join("payload.exe");
    assert!(
        core.validate_user_export_path(&bad_ext, &["json", "txt"])
            .is_err()
    );
    let valid_export = export_dir.path().join("backup.aethervault");
    assert!(
        core.validate_user_export_path(&valid_export, &["aethervault", "json"])
            .is_ok()
    );

    // 4. Encrypted backup rejects passphrases shorter than 6 Unicode characters
    assert!(core.export_encrypted_backup("12345").is_err());
    assert!(core.export_encrypted_backup("密码太短了").is_err());
    let backup = core.export_encrypted_backup("六位安全密码").unwrap();
    assert!(backup.contains("\"kdf\": \"argon2id\""));
}
