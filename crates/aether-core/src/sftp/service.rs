use crate::error::{CoreError, CoreResult};
use crate::local_fs::service::sort_file_entries;
use crate::logging::LogService;
use crate::models::{
    DirListing, FileEntry, LogCategory, TransferDirection, TransferProgressEvent, TransferStatus,
};
use crate::ssh::SshSession;
use dashmap::DashMap;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::{FileAttributes, OpenFlags};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs::File as LocalFile;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const TRANSFER_CHUNK_SIZE: usize = 256 * 1024;
const MAX_INLINE_TEXT_BYTES: u64 = 2 * 1024 * 1024;
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(90);
const MAX_DIR_WALK_ENTRIES: usize = 20_000;

pub type TransferProgressSink = Arc<dyn Fn(TransferProgressEvent) + Send + Sync>;

struct TransferEmitter<'a> {
    transfer_id: &'a str,
    session_id: String,
    direction: TransferDirection,
    file_name: String,
    local_path: String,
    remote_path: String,
    total_bytes: u64,
    start: Instant,
    last_emit: Instant,
    sink: &'a TransferProgressSink,
}

impl<'a> TransferEmitter<'a> {
    #[allow(clippy::too_many_arguments)]
    fn new(
        transfer_id: &'a str,
        session_id: String,
        direction: TransferDirection,
        file_name: String,
        local_path: String,
        remote_path: String,
        total_bytes: u64,
        sink: &'a TransferProgressSink,
    ) -> Self {
        Self {
            transfer_id,
            session_id,
            direction,
            file_name,
            local_path,
            remote_path,
            total_bytes,
            start: Instant::now(),
            last_emit: Instant::now() - PROGRESS_EMIT_INTERVAL,
            sink,
        }
    }

    fn emit(&mut self, status: TransferStatus, bytes: u64, error: Option<String>, force: bool) {
        if !force && self.last_emit.elapsed() < PROGRESS_EMIT_INTERVAL {
            return;
        }
        self.last_emit = Instant::now();
        let elapsed = self.start.elapsed().as_secs_f64().max(0.001);
        let speed = (bytes as f64 / elapsed) as u64;
        (self.sink)(TransferProgressEvent {
            transfer_id: self.transfer_id.to_string(),
            session_id: self.session_id.clone(),
            direction: self.direction,
            file_name: self.file_name.clone(),
            local_path: self.local_path.clone(),
            remote_path: self.remote_path.clone(),
            transferred_bytes: bytes,
            total_bytes: self.total_bytes,
            speed_bytes_per_sec: speed,
            status,
            error,
        });
    }
}

struct ActiveTransferGuard<'a> {
    map: &'a DashMap<String, CancellationToken>,
    id: String,
}

impl Drop for ActiveTransferGuard<'_> {
    fn drop(&mut self) {
        self.map.remove(&self.id);
    }
}

fn is_retryable_sftp_transport_error(err: &CoreError) -> bool {
    match err {
        CoreError::Timeout(_) | CoreError::Io(_) => true,
        CoreError::Sftp(msg) => {
            // Inspect only the underlying error suffix after the last `: ` so filenames like
            // `/var/log/channel.log` never trigger false shared-SFTP resets.
            let tail = msg
                .rsplit_once(": ")
                .map(|(_, rhs)| rhs)
                .unwrap_or(msg.as_str())
                .to_ascii_lowercase();
            tail.contains("closed")
                || tail.contains("unexpected eof")
                || tail.contains("broken pipe")
                || tail.contains("timeout")
                || tail.contains("timed out")
                || tail.contains("channel closed")
                || tail.contains("connection reset")
        }
        _ => false,
    }
}

/// High-performance asynchronous SFTP service supporting visual browsing, safe file editing,
/// dedicated non-blocking transfer channels, file & recursive folder upload/download, and instant cancellation.
pub struct SftpService {
    active_transfers: DashMap<String, CancellationToken>,
}

impl SftpService {
    pub fn new() -> Self {
        Self {
            active_transfers: DashMap::new(),
        }
    }

    /// Executes an interactive SFTP operation with automatic single-retry channel recovery.
    async fn with_sftp_retry<T, F, Fut>(&self, session: &SshSession, op: F) -> CoreResult<T>
    where
        F: Fn(Arc<SftpSession>) -> Fut,
        Fut: Future<Output = CoreResult<T>>,
    {
        let sftp = session.get_or_open_sftp().await?;
        match op(sftp).await {
            Ok(v) => Ok(v),
            Err(first_err) => {
                if is_retryable_sftp_transport_error(&first_err) {
                    session.reset_sftp().await;
                    let sftp2 = session.get_or_open_sftp().await?;
                    op(sftp2).await
                } else {
                    Err(first_err)
                }
            }
        }
    }

    pub async fn list_dir(
        &self,
        session: &SshSession,
        path: Option<&str>,
    ) -> CoreResult<DirListing> {
        let requested = path.unwrap_or(".").trim();
        let requested = if requested.is_empty() { "." } else { requested }.to_string();

        self.with_sftp_retry(session, |sftp| {
            let req = requested.clone();
            async move { list_dir_with(&sftp, &req).await }
        })
        .await
    }

    pub async fn mkdir(
        &self,
        session: &SshSession,
        path: &str,
        logger: &LogService,
    ) -> CoreResult<()> {
        let target = path.to_string();
        self.with_sftp_retry(session, |sftp| {
            let p = target.clone();
            async move {
                sftp.create_dir(&p)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("mkdir '{p}' failed: {e}")))
            }
        })
        .await?;

        logger.info(
            LogCategory::Sftp,
            Some(session.info.session_id.clone()),
            format!("Created remote directory {path}"),
        );
        Ok(())
    }

    pub async fn rename(
        &self,
        session: &SshSession,
        old_path: &str,
        new_path: &str,
        logger: &LogService,
    ) -> CoreResult<()> {
        let old_p = old_path.to_string();
        let new_p = new_path.to_string();
        self.with_sftp_retry(session, |sftp| {
            let o = old_p.clone();
            let n = new_p.clone();
            async move {
                sftp.rename(&o, &n)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("rename failed: {e}")))
            }
        })
        .await?;

        logger.info(
            LogCategory::Sftp,
            Some(session.info.session_id.clone()),
            format!("Renamed {old_path} -> {new_path}"),
        );
        Ok(())
    }

    /// Safely deletes a remote file, symlink, or directory.
    /// Uses `symlink_metadata` (`lstat`) to NEVER follow symlinks into real target directories
    /// and blocks catastrophic deletion of `/`.
    pub async fn delete(
        &self,
        session: &SshSession,
        path: &str,
        _is_dir_hint: bool,
        logger: &LogService,
    ) -> CoreResult<()> {
        let normalized = normalize_trailing_slash(path.trim());
        let lexical = resolve_lexical_posix(&normalized);
        if lexical.is_empty()
            || lexical == "/"
            || lexical == "."
            || lexical == ".."
            || lexical.starts_with("../")
        {
            return Err(CoreError::InvalidInput(
                "Refusing to delete root or relative path".into(),
            ));
        }

        let target = normalized.clone();
        let deleted_dir = self
            .with_sftp_retry(session, |sftp| {
                let p = target.clone();
                async move {
                    let meta = sftp
                        .symlink_metadata(&p)
                        .await
                        .map_err(|e| CoreError::Sftp(format!("lstat '{p}' failed: {e}")))?;
                    if meta.is_symlink() || !meta.is_dir() {
                        sftp.remove_file(&p)
                            .await
                            .map_err(|e| CoreError::Sftp(format!("delete '{p}' failed: {e}")))?;
                        Ok(false)
                    } else {
                        let mut deleted_count = 0usize;
                        remove_dir_recursive(&sftp, &p, 0, &mut deleted_count).await?;
                        Ok(true)
                    }
                }
            })
            .await?;

        logger.info(
            LogCategory::Sftp,
            Some(session.info.session_id.clone()),
            format!(
                "Deleted remote {} {normalized}",
                if deleted_dir { "directory" } else { "file" }
            ),
        );
        Ok(())
    }

    pub async fn chmod(
        &self,
        session: &SshSession,
        path: &str,
        mode_octal: u32,
        logger: &LogService,
    ) -> CoreResult<()> {
        let target = path.to_string();
        let mode = mode_octal & 0o7777;
        self.with_sftp_retry(session, |sftp| {
            let p = target.clone();
            async move {
                let attrs = FileAttributes {
                    permissions: Some(mode),
                    ..Default::default()
                };
                sftp.set_metadata(&p, attrs)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("chmod '{p}' failed: {e}")))
            }
        })
        .await?;

        logger.info(
            LogCategory::Sftp,
            Some(session.info.session_id.clone()),
            format!("Changed mode of {path} to {mode:o}"),
        );
        Ok(())
    }

    /// Reads up to 2 MB of UTF-8 text via bounded streaming (safe against `/proc/*` or FIFO size=0 OOM/hang
    /// and rejects binary / non-UTF-8 files instead of silently corrupting them).
    pub async fn read_text(&self, session: &SshSession, path: &str) -> CoreResult<String> {
        let target = path.to_string();
        self.with_sftp_retry(session, |sftp| {
            let p = target.clone();
            async move {
                let meta = sftp
                    .metadata(&p)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("stat '{p}' failed: {e}")))?;
                if meta.is_dir() {
                    return Err(CoreError::InvalidInput(
                        "Cannot preview a directory as text".into(),
                    ));
                }
                if meta.permissions.is_some() && !meta.is_regular() {
                    return Err(CoreError::InvalidInput(
                        "Cannot preview a special file (FIFO, socket, or device node) as text"
                            .into(),
                    ));
                }
                if meta.size.unwrap_or(0) > MAX_INLINE_TEXT_BYTES {
                    return Err(CoreError::InvalidInput(
                        "File exceeds 2 MB inline preview limit; download it instead.".into(),
                    ));
                }

                let file = sftp
                    .open(&p)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("open '{p}' failed: {e}")))?;
                let mut limited = file.take(MAX_INLINE_TEXT_BYTES + 1);
                let mut bytes = Vec::with_capacity(
                    (meta.size.unwrap_or(8192) as usize).min(MAX_INLINE_TEXT_BYTES as usize),
                );
                limited
                    .read_to_end(&mut bytes)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("read '{p}' failed: {e}")))?;

                if bytes.len() as u64 > MAX_INLINE_TEXT_BYTES {
                    return Err(CoreError::InvalidInput(
                        "File exceeds 2 MB inline preview limit; download it instead.".into(),
                    ));
                }
                if bytes.iter().take(8192).any(|&b| b == 0) {
                    return Err(CoreError::InvalidInput(
                        "Binary file cannot be edited as plain text; download it instead.".into(),
                    ));
                }
                String::from_utf8(bytes).map_err(|_| {
                    CoreError::InvalidInput(
                        "File is not valid UTF-8 text; download it to avoid encoding corruption."
                            .into(),
                    )
                })
            }
        })
        .await
    }

    /// Saves remote UTF-8 text safely (preserving original permissions and avoiding in-place truncation on mid-write drop).
    pub async fn write_text(
        &self,
        session: &SshSession,
        path: &str,
        content: &str,
        logger: &LogService,
    ) -> CoreResult<()> {
        let target = path.to_string();
        let bytes = content.as_bytes().to_vec();

        self.with_sftp_retry(session, |sftp| {
            let p = target.clone();
            let payload = bytes.clone();
            async move {
                // Preserve remote symlinks: if `p` is a symlink, resolve its real target before
                // atomic temp+rename so we never replace the symlink itself with a regular file!
                let write_target = match sftp.symlink_metadata(&p).await {
                    Ok(lmeta) if lmeta.is_symlink() => {
                        sftp.canonicalize(&p).await.unwrap_or_else(|_| p.clone())
                    }
                    _ => p.clone(),
                };

                let orig_mode = sftp
                    .metadata(&write_target)
                    .await
                    .ok()
                    .and_then(|m| m.permissions)
                    .map(|perm| perm & 0o7777);

                let parent = if write_target.contains('/') {
                    posix_parent(&write_target).unwrap_or_else(|| "/".to_string())
                } else {
                    ".".to_string()
                };
                let tmp_path = join_posix_path(
                    &parent,
                    &format!(".aether_edit_{}.tmp", Uuid::new_v4().simple()),
                );

                // Create temp file with original permissions from creation (avoiding default-umask
                // exposure window for 0600 secrets), then prefer OpenSSH `posix-rename@openssh.com`.
                let create_attrs = FileAttributes {
                    permissions: orig_mode,
                    ..Default::default()
                };
                let write_tmp_res: Result<(), ()> = async {
                    let mut tmp_file = sftp
                        .open_with_flags_and_attributes(
                            &tmp_path,
                            OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE,
                            create_attrs,
                        )
                        .await
                        .map_err(|_| ())?;
                    tmp_file.write_all(&payload).await.map_err(|_| ())?;
                    tmp_file.close().await.map_err(|_| ())?;
                    Ok(())
                }
                .await;

                let atomic_ok = match write_tmp_res {
                    Ok(()) => {
                        if let Some(mode) = orig_mode {
                            let _ = sftp
                                .set_metadata(
                                    &tmp_path,
                                    FileAttributes {
                                        permissions: Some(mode),
                                        ..Default::default()
                                    },
                                )
                                .await;
                        }
                        let renamed = match sftp.posix_rename(&tmp_path, &write_target).await {
                            Ok(true) => true,
                            _ => sftp.rename(&tmp_path, &write_target).await.is_ok(),
                        };
                        if renamed {
                            true
                        } else {
                            let _ = sftp.remove_file(&tmp_path).await;
                            false
                        }
                    }
                    Err(()) => {
                        let _ = sftp.remove_file(&tmp_path).await;
                        false
                    }
                };

                if !atomic_ok {
                    sftp.write(&write_target, &payload).await.map_err(|e| {
                        CoreError::Sftp(format!("write '{write_target}' failed: {e}"))
                    })?;
                }
                Ok(())
            }
        })
        .await?;

        logger.info(
            LogCategory::Sftp,
            Some(session.info.session_id.clone()),
            format!("Saved remote file {path} ({} bytes)", content.len()),
        );
        Ok(())
    }

    /// Streams a local file or directory recursively to the remote server over a dedicated SFTP channel
    /// so heavy transfers never block interactive browsing.
    pub async fn upload_file(
        &self,
        session: &SshSession,
        local_path: &str,
        remote_path: &str,
        transfer_id_override: Option<String>,
        logger: &LogService,
        on_progress: TransferProgressSink,
    ) -> CoreResult<String> {
        let transfer_id = transfer_id_override
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let token = CancellationToken::new();
        self.active_transfers
            .insert(transfer_id.clone(), token.clone());
        let _guard = ActiveTransferGuard {
            map: &self.active_transfers,
            id: transfer_id.clone(),
        };

        let file_name = Path::new(local_path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| local_path.to_string());

        let local_meta = tokio::fs::metadata(local_path).await?;
        let result = if local_meta.is_dir() {
            self.run_upload_dir(
                &transfer_id,
                session,
                local_path,
                remote_path,
                &file_name,
                token,
                &on_progress,
            )
            .await
        } else {
            self.run_upload_single(
                &transfer_id,
                session,
                local_path,
                remote_path,
                &file_name,
                token,
                &on_progress,
            )
            .await
        };

        match &result {
            Ok(()) => logger.info(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Uploaded {local_path} -> {remote_path}"),
            ),
            Err(CoreError::Cancelled) => logger.warn(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Cancelled upload of {file_name}"),
            ),
            Err(e) => logger.error(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Upload failed for {file_name}"),
                Some(e.to_string()),
            ),
        }

        result.map(|()| transfer_id)
    }

    /// Streams a remote file OR remote directory recursively to local disk over a dedicated SFTP channel.
    pub async fn download_file(
        &self,
        session: &SshSession,
        remote_path: &str,
        local_path: &str,
        transfer_id_override: Option<String>,
        logger: &LogService,
        on_progress: TransferProgressSink,
    ) -> CoreResult<String> {
        let transfer_id = transfer_id_override
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let token = CancellationToken::new();
        self.active_transfers
            .insert(transfer_id.clone(), token.clone());
        let _guard = ActiveTransferGuard {
            map: &self.active_transfers,
            id: transfer_id.clone(),
        };

        let file_name = remote_path
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(remote_path)
            .to_string();

        let (sftp, dedicated) = open_transfer_channel(session).await?;
        let meta = match sftp.metadata(remote_path).await {
            Ok(m) => m,
            Err(e) => {
                if dedicated {
                    let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
                }
                return Err(CoreError::Sftp(format!("stat '{remote_path}' failed: {e}")));
            }
        };

        let result = if meta.is_dir() {
            self.run_download_dir(
                &transfer_id,
                session,
                &sftp,
                remote_path,
                local_path,
                &file_name,
                token,
                &on_progress,
            )
            .await
        } else {
            self.run_download_single(
                &transfer_id,
                session,
                &sftp,
                remote_path,
                local_path,
                &file_name,
                meta.size.unwrap_or(0),
                token,
                &on_progress,
            )
            .await
        };

        if dedicated {
            let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
        }

        match &result {
            Ok(()) => logger.info(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Downloaded {remote_path} -> {local_path}"),
            ),
            Err(CoreError::Cancelled) => logger.warn(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Cancelled download of {file_name}"),
            ),
            Err(e) => logger.error(
                LogCategory::Sftp,
                Some(session.info.session_id.clone()),
                format!("Download failed for {file_name}"),
                Some(e.to_string()),
            ),
        }

        result.map(|()| transfer_id)
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_upload_single(
        &self,
        transfer_id: &str,
        session: &SshSession,
        local_path: &str,
        remote_path: &str,
        file_name: &str,
        token: CancellationToken,
        on_progress: &TransferProgressSink,
    ) -> CoreResult<()> {
        let mut local_file = LocalFile::open(local_path).await?;
        let total_bytes = local_file.metadata().await?.len();
        let (sftp, dedicated) = open_transfer_channel(session).await?;

        let mut emitter = TransferEmitter::new(
            transfer_id,
            session.info.session_id.clone(),
            TransferDirection::Upload,
            file_name.to_string(),
            local_path.to_string(),
            remote_path.to_string(),
            total_bytes,
            on_progress,
        );
        emitter.emit(TransferStatus::Running, 0, None, true);

        let mut remote_file = match sftp.create(remote_path).await {
            Ok(f) => f,
            Err(e) => {
                let err = CoreError::Sftp(format!("failed to create remote '{remote_path}': {e}"));
                if dedicated {
                    let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
                }
                emitter.emit(TransferStatus::Failed, 0, Some(err.to_string()), true);
                return Err(err);
            }
        };

        let mut transferred = 0u64;
        // Include `remote_file.close()` inside the fallible transfer block so trailing pipelined
        // write errors (e.g. remote ENOSPC) still clean up partial files, close dedicated channels,
        // and emit `TransferStatus::Failed`.
        let upload_res: CoreResult<()> = async {
            let copy_res = stream_copy_cancelable(
                &mut local_file,
                &mut remote_file,
                &mut transferred,
                &token,
                &mut emitter,
            )
            .await;
            let close_res = remote_file
                .close()
                .await
                .map_err(|e| CoreError::Sftp(format!("remote close failed: {e}")));
            copy_res?;
            close_res
        }
        .await;

        match upload_res {
            Ok(()) => {
                emitter.emit(TransferStatus::Completed, total_bytes, None, true);
                if dedicated {
                    let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
                }
                Ok(())
            }
            Err(err) => {
                let _ = sftp.remove_file(remote_path).await;
                if dedicated {
                    let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
                }
                match err {
                    CoreError::Cancelled => {
                        emitter.emit(
                            TransferStatus::Cancelled,
                            transferred,
                            Some("Cancelled".into()),
                            true,
                        );
                    }
                    ref e => {
                        emitter.emit(
                            TransferStatus::Failed,
                            transferred,
                            Some(e.to_string()),
                            true,
                        );
                    }
                }
                Err(err)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_upload_dir(
        &self,
        transfer_id: &str,
        session: &SshSession,
        local_root: &str,
        remote_root: &str,
        dir_name: &str,
        token: CancellationToken,
        on_progress: &TransferProgressSink,
    ) -> CoreResult<()> {
        let mut emitter = TransferEmitter::new(
            transfer_id,
            session.info.session_id.clone(),
            TransferDirection::Upload,
            format!("{dir_name}/"),
            local_root.to_string(),
            remote_root.to_string(),
            0,
            on_progress,
        );
        emitter.emit(TransferStatus::Running, 0, None, true);

        let mut remote_dirs = vec![remote_root.to_string()];
        let mut files_to_upload: Vec<(PathBuf, String)> = Vec::new();
        let mut total_bytes: u64 = 0;
        let mut seen_entries = 0usize;

        let walk_res: CoreResult<()> = async {
            let mut stack = vec![(PathBuf::from(local_root), remote_root.to_string())];
            while let Some((local_dir, remote_dir)) = stack.pop() {
                if token.is_cancelled() {
                    return Err(CoreError::Cancelled);
                }
                let mut rd = tokio::fs::read_dir(&local_dir).await?;
                while let Some(entry) = rd.next_entry().await? {
                    seen_entries += 1;
                    if seen_entries > MAX_DIR_WALK_ENTRIES {
                        return Err(CoreError::InvalidInput(format!(
                            "Directory exceeds {MAX_DIR_WALK_ENTRIES} item upload limit"
                        )));
                    }
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().into_owned();
                    let child_remote = join_posix_path(&remote_dir, &name);
                    // Use symlink_metadata so we never follow symlink cycles on upload.
                    let meta = tokio::fs::symlink_metadata(&path).await?;
                    if meta.file_type().is_symlink() {
                        continue;
                    }
                    if meta.is_dir() {
                        remote_dirs.push(child_remote.clone());
                        stack.push((path, child_remote));
                    } else if meta.is_file() {
                        total_bytes += meta.len();
                        files_to_upload.push((path, child_remote));
                    }
                }
            }
            Ok(())
        }
        .await;

        if let Err(err) = walk_res {
            match err {
                CoreError::Cancelled => {
                    emitter.emit(TransferStatus::Cancelled, 0, Some("Cancelled".into()), true);
                }
                ref e => {
                    emitter.emit(TransferStatus::Failed, 0, Some(e.to_string()), true);
                }
            }
            return Err(err);
        }

        emitter.total_bytes = total_bytes;
        emitter.emit(TransferStatus::Running, 0, None, true);

        let (sftp, dedicated) = match open_transfer_channel(session).await {
            Ok(pair) => pair,
            Err(err) => {
                emitter.emit(TransferStatus::Failed, 0, Some(err.to_string()), true);
                return Err(err);
            }
        };
        let mut transferred = 0u64;

        let outcome: CoreResult<()> =
            async {
                for rdir in &remote_dirs {
                    if token.is_cancelled() {
                        return Err(CoreError::Cancelled);
                    }
                    if let Err(e) = sftp.create_dir(rdir.as_str()).await {
                        // Tolerate already-existing directory; surface real permission/I/O failures.
                        if sftp
                            .metadata(rdir.as_str())
                            .await
                            .map(|m| m.is_dir())
                            .unwrap_or(false)
                        {
                            continue;
                        }
                        return Err(CoreError::Sftp(format!("mkdir '{rdir}' failed: {e}")));
                    }
                }

                for (local_path, remote_path) in files_to_upload {
                    if token.is_cancelled() {
                        return Err(CoreError::Cancelled);
                    }
                    let mut local_file = LocalFile::open(&local_path).await?;
                    let mut remote_file = sftp.create(remote_path.as_str()).await.map_err(|e| {
                        CoreError::Sftp(format!("create '{remote_path}' failed: {e}"))
                    })?;

                    if let Err(err) = stream_copy_cancelable(
                        &mut local_file,
                        &mut remote_file,
                        &mut transferred,
                        &token,
                        &mut emitter,
                    )
                    .await
                    {
                        let _ = remote_file.close().await;
                        let _ = sftp.remove_file(remote_path.as_str()).await;
                        return Err(err);
                    }

                    remote_file.close().await.map_err(|e| {
                        CoreError::Sftp(format!("close '{remote_path}' failed: {e}"))
                    })?;
                }
                Ok(())
            }
            .await;

        if dedicated {
            let _ = tokio::time::timeout(Duration::from_secs(3), sftp.close()).await;
        }

        match outcome {
            Ok(()) => {
                emitter.emit(TransferStatus::Completed, total_bytes, None, true);
                Ok(())
            }
            Err(CoreError::Cancelled) => {
                emitter.emit(
                    TransferStatus::Cancelled,
                    transferred,
                    Some("Cancelled".into()),
                    true,
                );
                Err(CoreError::Cancelled)
            }
            Err(err) => {
                emitter.emit(
                    TransferStatus::Failed,
                    transferred,
                    Some(err.to_string()),
                    true,
                );
                Err(err)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_download_single(
        &self,
        transfer_id: &str,
        session: &SshSession,
        sftp: &Arc<SftpSession>,
        remote_path: &str,
        local_path: &str,
        file_name: &str,
        total_bytes: u64,
        token: CancellationToken,
        on_progress: &TransferProgressSink,
    ) -> CoreResult<()> {
        let mut emitter = TransferEmitter::new(
            transfer_id,
            session.info.session_id.clone(),
            TransferDirection::Download,
            file_name.to_string(),
            local_path.to_string(),
            remote_path.to_string(),
            total_bytes,
            on_progress,
        );
        emitter.emit(TransferStatus::Running, 0, None, true);

        let mut remote_file = match sftp.open(remote_path).await {
            Ok(f) => f,
            Err(e) => {
                let err = CoreError::Sftp(format!("failed to open remote '{remote_path}': {e}"));
                emitter.emit(TransferStatus::Failed, 0, Some(err.to_string()), true);
                return Err(err);
            }
        };
        if let Ok(existing_meta) = tokio::fs::symlink_metadata(local_path).await
            && existing_meta.file_type().is_symlink()
        {
            let _ = remote_file.close().await;
            let err = CoreError::InvalidInput(format!(
                "Refusing to overwrite symlink destination '{local_path}'"
            ));
            emitter.emit(TransferStatus::Failed, 0, Some(err.to_string()), true);
            return Err(err);
        }
        let mut local_file = match LocalFile::create(local_path).await {
            Ok(f) => f,
            Err(e) => {
                let _ = remote_file.close().await;
                let err = CoreError::Io(e);
                emitter.emit(TransferStatus::Failed, 0, Some(err.to_string()), true);
                return Err(err);
            }
        };
        let mut transferred = 0u64;

        let download_res: CoreResult<()> = async {
            stream_copy_cancelable(
                &mut remote_file,
                &mut local_file,
                &mut transferred,
                &token,
                &mut emitter,
            )
            .await?;
            local_file.flush().await?;
            Ok(())
        }
        .await;

        match download_res {
            Ok(()) => {
                let _ = remote_file.close().await;
                emitter.emit(TransferStatus::Completed, transferred, None, true);
                Ok(())
            }
            Err(err) => {
                drop(local_file);
                let _ = remote_file.close().await;
                let _ = tokio::fs::remove_file(local_path).await;
                match err {
                    CoreError::Cancelled => {
                        emitter.emit(
                            TransferStatus::Cancelled,
                            transferred,
                            Some("Cancelled".into()),
                            true,
                        );
                    }
                    ref e => {
                        emitter.emit(
                            TransferStatus::Failed,
                            transferred,
                            Some(e.to_string()),
                            true,
                        );
                    }
                }
                Err(err)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_download_dir(
        &self,
        transfer_id: &str,
        session: &SshSession,
        sftp: &Arc<SftpSession>,
        remote_root: &str,
        local_root: &str,
        dir_name: &str,
        token: CancellationToken,
        on_progress: &TransferProgressSink,
    ) -> CoreResult<()> {
        let mut emitter = TransferEmitter::new(
            transfer_id,
            session.info.session_id.clone(),
            TransferDirection::Download,
            format!("{dir_name}/"),
            local_root.to_string(),
            remote_root.to_string(),
            0,
            on_progress,
        );
        emitter.emit(TransferStatus::Running, 0, None, true);

        let local_root_path = PathBuf::from(local_root);
        let mut local_dirs = vec![local_root_path.clone()];
        let mut files_to_download: Vec<(String, PathBuf)> = Vec::new();
        let mut total_bytes = 0u64;
        let mut seen = 0usize;

        let walk_res: CoreResult<()> = async {
            let mut stack = vec![(remote_root.to_string(), local_root_path.clone())];
            while let Some((rdir, ldir)) = stack.pop() {
                if token.is_cancelled() {
                    return Err(CoreError::Cancelled);
                }
                let rd = sftp
                    .read_dir(rdir.as_str())
                    .await
                    .map_err(|e| CoreError::Sftp(format!("read_dir '{rdir}' failed: {e}")))?;
                for entry in rd {
                    seen += 1;
                    if seen > MAX_DIR_WALK_ENTRIES {
                        return Err(CoreError::InvalidInput(format!(
                            "Remote directory exceeds {MAX_DIR_WALK_ENTRIES} item download limit"
                        )));
                    }
                    let name = entry.file_name();
                    if name == "." || name == ".." {
                        continue;
                    }
                    validate_remote_entry_name(&name)?;
                    let meta = entry.metadata();
                    if meta.is_symlink() {
                        continue;
                    }
                    let child_remote = join_posix_path(&rdir, &name);
                    let child_local = ldir.join(&name);
                    if !child_local.starts_with(&local_root_path) {
                        return Err(CoreError::InvalidInput(format!(
                            "Remote entry '{name}' escaped target directory"
                        )));
                    }
                    if meta.is_dir() {
                        local_dirs.push(child_local.clone());
                        stack.push((child_remote, child_local));
                    } else if meta.is_regular() || meta.permissions.is_none() {
                        total_bytes += meta.size.unwrap_or(0);
                        files_to_download.push((child_remote, child_local));
                    }
                }
            }
            Ok(())
        }
        .await;

        if let Err(err) = walk_res {
            match err {
                CoreError::Cancelled => {
                    emitter.emit(TransferStatus::Cancelled, 0, Some("Cancelled".into()), true);
                }
                ref e => {
                    emitter.emit(TransferStatus::Failed, 0, Some(e.to_string()), true);
                }
            }
            return Err(err);
        }

        emitter.total_bytes = total_bytes;
        emitter.emit(TransferStatus::Running, 0, None, true);

        let mut transferred = 0u64;
        let outcome: CoreResult<()> = async {
            for ldir in &local_dirs {
                if token.is_cancelled() {
                    return Err(CoreError::Cancelled);
                }
                tokio::fs::create_dir_all(ldir).await?;
            }
            for (rpath, lpath) in files_to_download {
                if token.is_cancelled() {
                    return Err(CoreError::Cancelled);
                }
                let mut remote_file = sftp
                    .open(rpath.as_str())
                    .await
                    .map_err(|e| CoreError::Sftp(format!("open '{rpath}' failed: {e}")))?;
                let mut local_file = LocalFile::create(&lpath).await?;
                if let Err(err) = stream_copy_cancelable(
                    &mut remote_file,
                    &mut local_file,
                    &mut transferred,
                    &token,
                    &mut emitter,
                )
                .await
                {
                    drop(local_file);
                    let _ = remote_file.close().await;
                    let _ = tokio::fs::remove_file(&lpath).await;
                    return Err(err);
                }
                local_file.flush().await?;
                let _ = remote_file.close().await;
            }
            Ok(())
        }
        .await;

        match outcome {
            Ok(()) => {
                emitter.emit(TransferStatus::Completed, transferred, None, true);
                Ok(())
            }
            Err(CoreError::Cancelled) => {
                emitter.emit(
                    TransferStatus::Cancelled,
                    transferred,
                    Some("Cancelled".into()),
                    true,
                );
                Err(CoreError::Cancelled)
            }
            Err(err) => {
                emitter.emit(
                    TransferStatus::Failed,
                    transferred,
                    Some(err.to_string()),
                    true,
                );
                Err(err)
            }
        }
    }

    pub fn cancel_transfer(&self, transfer_id: &str) {
        if let Some(entry) = self.active_transfers.get(transfer_id) {
            entry.value().cancel();
        }
    }

    pub fn cancel_all(&self) {
        for entry in self.active_transfers.iter() {
            entry.value().cancel();
        }
    }
}

impl Default for SftpService {
    fn default() -> Self {
        Self::new()
    }
}

/// Opens a dedicated SFTP subsystem channel for heavy transfers, gracefully falling back to
/// the shared interactive session if the remote server restricts concurrent `MaxSessions`.
async fn open_transfer_channel(session: &SshSession) -> CoreResult<(Arc<SftpSession>, bool)> {
    match session.open_dedicated_sftp().await {
        Ok(s) => Ok((s, true)),
        Err(_) => Ok((session.get_or_open_sftp().await?, false)),
    }
}

/// Shared cancelable chunk-streaming helper used across single-file and recursive transfers.
async fn stream_copy_cancelable<R, W>(
    reader: &mut R,
    writer: &mut W,
    transferred: &mut u64,
    token: &CancellationToken,
    emitter: &mut TransferEmitter<'_>,
) -> CoreResult<()>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buf = vec![0u8; TRANSFER_CHUNK_SIZE];
    loop {
        let n = tokio::select! {
            biased;
            _ = token.cancelled() => return Err(CoreError::Cancelled),
            res = reader.read(&mut buf) => res.map_err(|e| CoreError::Sftp(format!("read failed: {e}")))?,
        };
        if n == 0 {
            break;
        }
        tokio::select! {
            biased;
            _ = token.cancelled() => return Err(CoreError::Cancelled),
            res = writer.write_all(&buf[..n]) => res.map_err(|e| CoreError::Sftp(format!("write failed: {e}")))?,
        }
        *transferred += n as u64;
        emitter.emit(TransferStatus::Running, *transferred, None, false);
    }
    Ok(())
}

async fn list_dir_with(sftp: &SftpSession, requested: &str) -> CoreResult<DirListing> {
    let (canonical, read_dir) = if is_clean_absolute_posix(requested) {
        let normalized = normalize_trailing_slash(requested);
        match sftp.read_dir(normalized.as_str()).await {
            Ok(rd) => (normalized, rd),
            Err(_) => {
                let resolved = sftp.canonicalize(requested).await.map_err(|e| {
                    CoreError::Sftp(format!("failed to resolve '{requested}': {e}"))
                })?;
                let rd = sftp
                    .read_dir(resolved.as_str())
                    .await
                    .map_err(|e| CoreError::Sftp(format!("failed to read '{resolved}': {e}")))?;
                (resolved, rd)
            }
        }
    } else {
        let resolved = sftp
            .canonicalize(requested)
            .await
            .map_err(|e| CoreError::Sftp(format!("failed to resolve '{requested}': {e}")))?;
        let rd = sftp
            .read_dir(resolved.as_str())
            .await
            .map_err(|e| CoreError::Sftp(format!("failed to read '{resolved}': {e}")))?;
        (resolved, rd)
    };

    let mut entries: Vec<FileEntry> = read_dir
        .map(|entry| {
            let meta = entry.metadata();
            let name = entry.file_name();
            let full_path = join_posix_path(&canonical, &name);
            let is_dir = meta.is_dir();
            let is_symlink = meta.is_symlink();
            let perms = meta.permissions;
            let perms_display = format!(
                "{}{}",
                if is_dir {
                    'd'
                } else if is_symlink {
                    'l'
                } else {
                    '-'
                },
                meta.permissions()
            );

            FileEntry {
                name,
                path: full_path,
                is_dir,
                is_symlink,
                size: meta.size.unwrap_or(0),
                modified_at: meta.mtime.map(|m| m as i64),
                permissions: perms.map(|p| p & 0o7777),
                permissions_display: perms_display,
            }
        })
        .collect();

    sort_file_entries(&mut entries);

    Ok(DirListing {
        parent: posix_parent(&canonical),
        path: canonical,
        entries,
    })
}

const MAX_DELETE_DEPTH: usize = 64;

fn remove_dir_recursive<'a>(
    sftp: &'a SftpSession,
    path: &'a str,
    depth: usize,
    deleted_count: &'a mut usize,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = CoreResult<()>> + Send + 'a>> {
    Box::pin(async move {
        if depth > MAX_DELETE_DEPTH {
            return Err(CoreError::InvalidInput(
                "Remote directory nesting exceeds safe delete depth".into(),
            ));
        }
        let entries: Vec<(String, bool)> = sftp
            .read_dir(path)
            .await
            .map_err(|e| CoreError::Sftp(format!("read_dir '{path}' failed: {e}")))?
            .filter_map(|e| {
                let name = e.file_name();
                if name == "." || name == ".." {
                    return None;
                }
                let meta = e.metadata();
                // NEVER traverse symlinks when deleting directories.
                let real_dir = !meta.is_symlink() && meta.is_dir();
                Some((join_posix_path(path, &name), real_dir))
            })
            .collect();

        for (child_path, child_is_dir) in entries {
            *deleted_count += 1;
            if *deleted_count > MAX_DIR_WALK_ENTRIES {
                return Err(CoreError::InvalidInput(format!(
                    "Remote delete exceeded {MAX_DIR_WALK_ENTRIES} item safety limit"
                )));
            }
            if child_is_dir {
                remove_dir_recursive(sftp, &child_path, depth + 1, deleted_count).await?;
            } else {
                sftp.remove_file(&child_path)
                    .await
                    .map_err(|e| CoreError::Sftp(format!("remove '{child_path}' failed: {e}")))?;
            }
        }

        sftp.remove_dir(path)
            .await
            .map_err(|e| CoreError::Sftp(format!("rmdir '{path}' failed: {e}")))?;
        Ok(())
    })
}

/// Strictly validates a remote SFTP directory entry name before joining it onto a local path.
/// Blocks POSIX traversal (`..`, `/`), Windows drive prefixes (`C:evil.bat`), NTFS ADS (`a:b`),
/// NUL bytes, trailing dots/spaces, and Windows reserved device names (`CON`, `NUL`, `COM1`, etc.).
pub fn validate_remote_entry_name(name: &str) -> CoreResult<()> {
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.contains('/')
        || name.contains('\\')
        || name.contains('\0')
        || name.contains(':')
        || name.ends_with('.')
        || name.ends_with(' ')
    {
        return Err(CoreError::InvalidInput(format!(
            "Unsafe remote filename rejected: '{name}'"
        )));
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or(name)
        .trim_end()
        .to_ascii_uppercase();
    if matches!(
        stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    ) {
        return Err(CoreError::InvalidInput(format!(
            "Reserved device filename rejected: '{name}'"
        )));
    }
    let mut comps = Path::new(name).components();
    match (comps.next(), comps.next()) {
        (Some(std::path::Component::Normal(_)), None) => Ok(()),
        _ => Err(CoreError::InvalidInput(format!(
            "Unsafe remote path component rejected: '{name}'"
        ))),
    }
}

fn resolve_lexical_posix(path: &str) -> String {
    let abs = path.starts_with('/');
    let mut stack: Vec<&str> = Vec::new();
    for seg in path.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if !stack.is_empty() {
                    stack.pop();
                } else if !abs {
                    stack.push("..");
                }
            }
            other => stack.push(other),
        }
    }
    if abs {
        if stack.is_empty() {
            "/".to_string()
        } else {
            format!("/{}", stack.join("/"))
        }
    } else {
        stack.join("/")
    }
}

fn is_clean_absolute_posix(path: &str) -> bool {
    if !path.starts_with('/') || path.contains("//") || path.contains('~') {
        return false;
    }
    for segment in path.split('/').skip(1) {
        if segment == "." || segment == ".." {
            return false;
        }
    }
    true
}

fn normalize_trailing_slash(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

fn join_posix_path(dir: &str, name: &str) -> String {
    if dir == "/" {
        format!("/{name}")
    } else if dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}/{name}")
    }
}

fn posix_parent(path: &str) -> Option<String> {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() || trimmed == "/" {
        return None;
    }
    match trimmed.rfind('/') {
        Some(0) => Some("/".to_string()),
        Some(idx) => Some(trimmed[..idx].to_string()),
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_remote_entry_name_rejects_windows_and_posix_traversal() {
        for bad in [
            "",
            ".",
            "..",
            "../evil",
            "sub/file",
            "sub\\file",
            "C:evil.bat",
            "D:autoexec.bat",
            "file.txt:Zone.Identifier",
            "CON",
            "con.txt",
            "CON .txt",
            "NUL",
            "nul.log",
            "NUL .log",
            "PRN",
            "AUX",
            "COM1",
            "LPT9.txt",
            "trailing.",
            "trailing ",
            "bad\0null",
        ] {
            assert!(
                validate_remote_entry_name(bad).is_err(),
                "expected '{bad}' to be rejected"
            );
        }

        for good in [
            "config.toml",
            ".env",
            ".gitignore",
            "my-file_1.tar.gz",
            "console.log",
            "controller.rs",
            "中文文件.txt",
        ] {
            assert!(
                validate_remote_entry_name(good).is_ok(),
                "expected '{good}' to be accepted"
            );
        }
    }

    #[test]
    fn lexical_posix_resolution_detects_root_traversal() {
        assert_eq!(resolve_lexical_posix("/"), "/");
        assert_eq!(resolve_lexical_posix("/a/b/../.."), "/");
        assert_eq!(resolve_lexical_posix("/a/b/../../../"), "/");
        assert_eq!(resolve_lexical_posix("/var/log/../www/"), "/var/www");
    }
}
