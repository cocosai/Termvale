use crate::error::{CoreError, CoreResult};
use crate::models::{SessionInfo, SessionStreamEvent};
use crate::ssh::handler::{
    AetherSshHandler, RemoteForwardKey, RemoteForwardTarget, normalize_forward_bind_host,
};
use dashmap::DashMap;
use russh::client::{Handle, Msg};
use russh::{Channel, ChannelMsg, Disconnect};
use russh_sftp::client::SftpSession;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::sync::{Mutex, mpsc};
use tokio::time::Instant;

const OUTPUT_BATCH_MAX_BYTES: usize = 64 * 1024;
const OUTPUT_BATCH_FLUSH_MS: u64 = 4;
const PTY_OPEN_TIMEOUT: Duration = Duration::from_secs(15);
const SFTP_OPEN_TIMEOUT: Duration = Duration::from_secs(15);
const EXEC_MAX_OUTPUT_BYTES: usize = 512 * 1024;

pub type SessionEventSink = Arc<dyn Fn(SessionStreamEvent) + Send + Sync>;
pub type SessionExitHook = Arc<dyn Fn(&str) + Send + Sync>;

enum TerminalCmd {
    Write(Vec<u8>),
    Resize { cols: u32, rows: u32 },
    Close,
}

#[derive(Debug, Clone)]
pub struct ExecOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: u32,
}

/// Active multiplexed SSH session hosting an interactive PTY shell,
/// non-blocking SFTP subsystem, exec channels, optional jump-host transport, and remote forwards.
pub struct SshSession {
    pub info: SessionInfo,
    pub(crate) target_ip: Option<std::net::IpAddr>,
    handle: Arc<Handle<AetherSshHandler>>,
    /// Keeps any intermediate jump-host SSH connections alive for the lifetime of this session.
    jump_handles: Mutex<Vec<Arc<Handle<AetherSshHandler>>>>,
    cmd_tx: mpsc::Sender<TerminalCmd>,
    sftp: Mutex<Option<Arc<SftpSession>>>,
    remote_forwards: Arc<DashMap<RemoteForwardKey, RemoteForwardTarget>>,
    exited: Arc<AtomicBool>,
}

impl SshSession {
    #[allow(clippy::too_many_arguments)]
    pub async fn start_pty(
        info: SessionInfo,
        target_ip: Option<std::net::IpAddr>,
        handle: Handle<AetherSshHandler>,
        jump_handles: Vec<Arc<Handle<AetherSshHandler>>>,
        remote_forwards: Arc<DashMap<RemoteForwardKey, RemoteForwardTarget>>,
        cols: u32,
        rows: u32,
        sink: SessionEventSink,
        on_exit: Option<SessionExitHook>,
    ) -> CoreResult<Self> {
        let handle = Arc::new(handle);

        let channel = tokio::time::timeout(PTY_OPEN_TIMEOUT, async {
            let ch = handle
                .channel_open_session()
                .await
                .map_err(|e| CoreError::Ssh(format!("failed to open SSH session channel: {e}")))?;

            ch.request_pty(true, "xterm-256color", cols.max(20), rows.max(5), 0, 0, &[])
                .await
                .map_err(|e| CoreError::Ssh(format!("PTY allocation failed: {e}")))?;

            let _ = ch.set_env(false, "COLORTERM", "truecolor").await;

            ch.request_shell(true)
                .await
                .map_err(|e| CoreError::Ssh(format!("remote shell launch failed: {e}")))?;

            Ok::<_, CoreError>(ch)
        })
        .await
        .map_err(|_| CoreError::Timeout("Timed out opening remote PTY shell".into()))??;

        let (cmd_tx, mut cmd_rx) = mpsc::channel::<TerminalCmd>(256);
        let sid_for_exit = info.session_id.clone();
        let exited = Arc::new(AtomicBool::new(false));
        let exited_bg = Arc::clone(&exited);

        // Pump PTY I/O with 4ms / 64KB output micro-batching using a single pinned Sleep timer.
        tokio::spawn(async move {
            let mut channel = channel;
            let mut batch = Vec::with_capacity(8192);
            let flush_sleep = tokio::time::sleep(Duration::from_secs(3600));
            tokio::pin!(flush_sleep);
            let mut flush_armed = false;
            let mut exit_reason: Option<String> = None;

            loop {
                tokio::select! {
                    biased;

                    cmd = cmd_rx.recv() => {
                        match cmd {
                            Some(TerminalCmd::Write(bytes)) => {
                                if !bytes.is_empty()
                                    && let Err(e) = channel.data(&bytes[..]).await
                                {
                                    sink(SessionStreamEvent::Error {
                                        message: format!("write failed: {e}"),
                                    });
                                    break;
                                }
                            }
                            Some(TerminalCmd::Resize { cols, rows }) => {
                                let _ = channel.window_change(cols.max(10), rows.max(4), 0, 0).await;
                            }
                            Some(TerminalCmd::Close) | None => {
                                let _ = channel.eof().await;
                                let _ = channel.close().await;
                                break;
                            }
                        }
                    }

                    msg = channel.wait() => {
                        match msg {
                            Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                                batch.extend_from_slice(&data);
                                if batch.len() >= OUTPUT_BATCH_MAX_BYTES {
                                    sink(SessionStreamEvent::Data(std::mem::take(&mut batch)));
                                    flush_armed = false;
                                } else if !flush_armed {
                                    flush_sleep.as_mut().reset(Instant::now() + Duration::from_millis(OUTPUT_BATCH_FLUSH_MS));
                                    flush_armed = true;
                                }
                            }
                            Some(ChannelMsg::ExitStatus { exit_status }) => {
                                exit_reason = Some(format!("Remote process exited with status {exit_status}"));
                            }
                            Some(ChannelMsg::Eof) => {
                                if !batch.is_empty() {
                                    sink(SessionStreamEvent::Data(std::mem::take(&mut batch)));
                                }
                                sink(SessionStreamEvent::Closed {
                                    reason: exit_reason.take().unwrap_or_else(|| "Remote shell reached EOF".into()),
                                });
                                break;
                            }
                            Some(ChannelMsg::Close) | None => {
                                if !batch.is_empty() {
                                    sink(SessionStreamEvent::Data(std::mem::take(&mut batch)));
                                }
                                sink(SessionStreamEvent::Closed {
                                    reason: exit_reason.take().unwrap_or_else(|| "SSH channel closed".into()),
                                });
                                break;
                            }
                            _ => {}
                        }
                    }

                    _ = &mut flush_sleep, if flush_armed => {
                        if !batch.is_empty() {
                            sink(SessionStreamEvent::Data(std::mem::take(&mut batch)));
                        }
                        flush_armed = false;
                    }
                }
            }

            exited_bg.store(true, Ordering::Release);
            if let Some(hook) = on_exit {
                hook(&sid_for_exit);
            }
        });

        Ok(Self {
            info,
            target_ip,
            handle,
            jump_handles: Mutex::new(jump_handles),
            cmd_tx,
            sftp: Mutex::new(None),
            remote_forwards,
            exited,
        })
    }

    pub fn has_exited(&self) -> bool {
        self.exited.load(Ordering::Acquire)
    }

    pub async fn write(&self, data: Vec<u8>) -> CoreResult<()> {
        self.cmd_tx
            .send(TerminalCmd::Write(data))
            .await
            .map_err(|_| CoreError::Ssh("session is no longer active".into()))
    }

    pub async fn resize(&self, cols: u32, rows: u32) -> CoreResult<()> {
        self.cmd_tx
            .send(TerminalCmd::Resize { cols, rows })
            .await
            .map_err(|_| CoreError::Ssh("session is no longer active".into()))
    }

    /// Opens a fresh independent SFTP subsystem channel (with timeout, never holding `self.sftp` mutex).
    pub async fn open_dedicated_sftp(&self) -> CoreResult<Arc<SftpSession>> {
        tokio::time::timeout(SFTP_OPEN_TIMEOUT, async {
            let channel = self
                .handle
                .channel_open_session()
                .await
                .map_err(|e| CoreError::Sftp(format!("failed to open SFTP channel: {e}")))?;

            channel
                .request_subsystem(true, "sftp")
                .await
                .map_err(|e| CoreError::Sftp(format!("failed to start SFTP subsystem: {e}")))?;

            let sftp = SftpSession::new(channel.into_stream())
                .await
                .map_err(|e| CoreError::Sftp(format!("SFTP handshake failed: {e}")))?;
            sftp.set_timeout(30);

            Ok(Arc::new(sftp))
        })
        .await
        .map_err(|_| CoreError::Timeout("Timed out opening SFTP subsystem".into()))?
    }

    /// Returns cached interactive SFTP subsystem (never holding mutex across network close).
    pub async fn get_or_open_sftp(&self) -> CoreResult<Arc<SftpSession>> {
        if let Some(existing) = self.sftp.lock().await.as_ref() {
            return Ok(Arc::clone(existing));
        }

        let opened = self.open_dedicated_sftp().await?;
        let existing_winner = {
            let mut guard = self.sftp.lock().await;
            if let Some(existing) = guard.as_ref() {
                Some(Arc::clone(existing))
            } else {
                *guard = Some(Arc::clone(&opened));
                None
            }
        };

        if let Some(winner) = existing_winner {
            // Mutex is already released — close our duplicate outside the lock with a timeout.
            let _ = tokio::time::timeout(Duration::from_secs(3), opened.close()).await;
            return Ok(winner);
        }

        Ok(opened)
    }

    /// Invalidates cached interactive SFTP handle without blocking across network close.
    pub async fn reset_sftp(&self) {
        let old = self.sftp.lock().await.take();
        if let Some(s) = old {
            let _ = tokio::time::timeout(Duration::from_secs(3), s.close()).await;
        }
    }

    /// Opens a direct-tcpip forwarding channel (used by JumpHost, `-L`, and `-D` SOCKS5 tunnels).
    pub async fn open_direct_tcpip(
        &self,
        target_host: &str,
        target_port: u16,
        originator_addr: &str,
        originator_port: u16,
    ) -> CoreResult<Channel<Msg>> {
        tokio::time::timeout(
            Duration::from_secs(15),
            self.handle.channel_open_direct_tcpip(
                target_host,
                target_port as u32,
                originator_addr,
                originator_port as u32,
            ),
        )
        .await
        .map_err(|_| CoreError::Timeout("Timed out opening direct-tcpip channel".into()))?
        .map_err(|e| CoreError::Ssh(format!("direct-tcpip channel failed: {e}")))
    }

    /// Requests remote `-R` TCP port forwarding on the SSH server.
    /// Pre-registers fixed non-zero bind ports before `tcpip_forward` returns so early connections are never dropped.
    pub async fn start_remote_forward(
        &self,
        bind_host: &str,
        bind_port: u16,
        target: RemoteForwardTarget,
    ) -> CoreResult<u16> {
        let norm_bind = normalize_forward_bind_host(bind_host);
        let pre_key = if bind_port != 0 {
            let k = (norm_bind.clone(), bind_port as u32);
            match self.remote_forwards.entry(k.clone()) {
                dashmap::mapref::entry::Entry::Occupied(_) => {
                    return Err(CoreError::InvalidInput(format!(
                        "Remote forward already active on {bind_host}:{bind_port}"
                    )));
                }
                dashmap::mapref::entry::Entry::Vacant(v) => {
                    v.insert(target.clone());
                }
            }
            Some(k)
        } else {
            None
        };

        let fwd_res = tokio::time::timeout(
            Duration::from_secs(15),
            self.handle.tcpip_forward(bind_host, bind_port as u32),
        )
        .await;

        let bound_port = match fwd_res {
            Ok(Ok(p)) => p,
            Ok(Err(e)) => {
                if let Some(k) = pre_key {
                    self.remote_forwards.remove(&k);
                }
                return Err(CoreError::Ssh(format!(
                    "remote tcpip-forward rejected: {e}"
                )));
            }
            Err(_) => {
                if let Some(k) = pre_key {
                    self.remote_forwards.remove(&k);
                }
                return Err(CoreError::Timeout(
                    "Timed out requesting remote forward".into(),
                ));
            }
        };

        let actual_port = if bound_port == 0 {
            bind_port as u32
        } else {
            bound_port
        };
        let final_key = (norm_bind, actual_port);
        if pre_key.as_ref() != Some(&final_key) {
            if let Some(k) = pre_key {
                self.remote_forwards.remove(&k);
            }
            self.remote_forwards.insert(final_key, target);
        }
        Ok(actual_port as u16)
    }

    pub async fn stop_remote_forward(&self, bind_host: &str, bind_port: u16) -> CoreResult<()> {
        let key = (normalize_forward_bind_host(bind_host), bind_port as u32);
        tokio::time::timeout(
            Duration::from_secs(5),
            self.handle
                .cancel_tcpip_forward(bind_host, bind_port as u32),
        )
        .await
        .map_err(|_| CoreError::Timeout("Remote forward cancellation timed out".into()))?
        .map_err(|e| CoreError::Ssh(format!("Remote forward cancellation failed: {e}")))?;
        if let Some((_, tgt)) = self.remote_forwards.remove(&key) {
            tgt.cancel.cancel();
        }
        Ok(())
    }

    /// Executes a non-interactive command on an ephemeral multiplexed SSH channel.
    /// Wraps channel-open + exec + drain inside a single timeout, captures stderr,
    /// and waits for `ExitStatus`/`ExitSignal` even when OpenSSH sends `EOF` first.
    pub async fn exec_command_full(
        &self,
        command: &str,
        timeout: Duration,
    ) -> CoreResult<ExecOutput> {
        tokio::time::timeout(timeout, async {
            let mut channel = self
                .handle
                .channel_open_session()
                .await
                .map_err(|e| CoreError::Ssh(format!("failed to open exec channel: {e}")))?;

            channel
                .exec(true, command.as_bytes().to_vec())
                .await
                .map_err(|e| CoreError::Ssh(format!("remote exec failed: {e}")))?;

            let mut stdout = Vec::with_capacity(8192);
            let mut stderr = Vec::new();
            let mut exit_code: u32 = 0;
            let mut got_exit = false;
            let mut got_eof = false;

            while let Some(msg) = channel.wait().await {
                match msg {
                    ChannelMsg::Data { data } => {
                        if stdout.len() < EXEC_MAX_OUTPUT_BYTES {
                            let rem = EXEC_MAX_OUTPUT_BYTES - stdout.len();
                            stdout.extend_from_slice(&data[..data.len().min(rem)]);
                        }
                    }
                    ChannelMsg::ExtendedData { data, ext: 1 } => {
                        if stderr.len() < 64 * 1024 {
                            let rem = 64 * 1024 - stderr.len();
                            stderr.extend_from_slice(&data[..data.len().min(rem)]);
                        }
                    }
                    ChannelMsg::ExitStatus { exit_status } => {
                        exit_code = exit_status;
                        got_exit = true;
                        if got_eof {
                            break;
                        }
                    }
                    ChannelMsg::ExitSignal { signal_name, .. } => {
                        // POSIX convention: killed by signal => non-zero exit status (>= 128).
                        exit_code = 128;
                        if stderr.is_empty() {
                            stderr.extend_from_slice(
                                format!("terminated by signal {signal_name:?}").as_bytes(),
                            );
                        }
                        got_exit = true;
                        if got_eof {
                            break;
                        }
                    }
                    ChannelMsg::Eof => {
                        got_eof = true;
                        if got_exit {
                            break;
                        }
                    }
                    ChannelMsg::Close => break,
                    _ => {}
                }
            }

            let _ = channel.close().await;

            Ok(ExecOutput {
                stdout: String::from_utf8_lossy(&stdout).into_owned(),
                stderr: String::from_utf8_lossy(&stderr).into_owned(),
                exit_code,
            })
        })
        .await
        .map_err(|_| CoreError::Timeout("remote command timed out".into()))?
    }

    pub async fn exec_command(
        &self,
        command: &str,
        timeout: Duration,
    ) -> CoreResult<(String, u32)> {
        let out = self.exec_command_full(command, timeout).await?;
        Ok((out.stdout, out.exit_code))
    }

    pub async fn disconnect(&self) {
        // Cancel all active `-R` remote forward tasks BEFORE clearing the map.
        for entry in self.remote_forwards.iter() {
            entry.value().cancel.cancel();
        }
        self.remote_forwards.clear();

        self.reset_sftp().await;
        // Non-blocking try_send prevents deadlocking on a stalled/blackholed TCP PTY write queue!
        let _ = self.cmd_tx.try_send(TerminalCmd::Close);
        let _ = tokio::time::timeout(
            Duration::from_secs(3),
            self.handle
                .disconnect(Disconnect::ByApplication, "User disconnected", "en"),
        )
        .await;
        let jumps = std::mem::take(&mut *self.jump_handles.lock().await);
        // Disconnect inner jump hosts before outer transport handles.
        for jh in jumps.into_iter().rev() {
            let _ = tokio::time::timeout(
                Duration::from_secs(2),
                jh.disconnect(Disconnect::ByApplication, "Parent session closed", "en"),
            )
            .await;
        }
    }
}
