use crate::error::CoreError;
use crate::logging::LogService;
use crate::models::{LogCategory, LogLevel};
use crate::ssh::proxy::strip_host_brackets;
use crate::ssh::tunnels::relay;
use crate::storage::{HostKeyStatus, KnownHostsStore};
use dashmap::DashMap;
use parking_lot::Mutex;
use russh::Channel;
use russh::client::{ChannelOpenHandle, DisconnectReason, Handler, Msg, Session};
use russh::keys::{HashAlg, PublicKeyOrCertificate};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio_util::sync::CancellationToken;

pub type DisconnectCallback = Arc<dyn Fn(&str) + Send + Sync>;
pub type RemoteForwardKey = (String, u32);

pub fn normalize_forward_bind_host(host: &str) -> String {
    let trimmed = strip_host_brackets(host).to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "*" || trimmed == "0.0.0.0" || trimmed == "::" {
        String::new()
    } else {
        trimmed
    }
}

#[derive(Clone)]
pub struct RemoteForwardTarget {
    pub target_host: String,
    pub target_port: u16,
    pub active_connections: Arc<AtomicU64>,
    pub bytes_forwarded: Arc<AtomicU64>,
    pub cancel: CancellationToken,
}

pub struct AetherSshHandler {
    pub session_id: String,
    pub host_key_id: String,
    pub known_hosts: Arc<KnownHostsStore>,
    pub logger: Arc<LogService>,
    /// User-confirmed fingerprint for first-time trust or intentional replacement.
    pub trust_host_key: Option<String>,
    pub replace_host_key: bool,
    /// Captures exact `HostKeyUnknown` / `HostKeyMismatch` error when handshake rejects server key.
    pub host_key_rejection: Arc<Mutex<Option<CoreError>>>,
    /// Shared map of active `-R` remote forwarded `(normalized_bind_host, port)` -> local targets.
    pub remote_forwards: Arc<DashMap<RemoteForwardKey, RemoteForwardTarget>>,
    /// Invoked when the underlying transport disconnects.
    pub on_disconnected: Option<DisconnectCallback>,
}

impl Handler for AetherSshHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let pubkey = server_public_key.public_key();
        let algorithm = pubkey.algorithm().as_str().to_string();
        let fingerprint = pubkey.fingerprint(HashAlg::Sha256).to_string();

        let status = self
            .known_hosts
            .verify(&self.host_key_id, &algorithm, &fingerprint);

        match status {
            HostKeyStatus::Trusted => {
                self.known_hosts
                    .touch_last_seen(&self.host_key_id, &algorithm);
                self.logger.record(
                    LogLevel::Debug,
                    LogCategory::Ssh,
                    Some(self.session_id.clone()),
                    format!(
                        "Verified trusted host key for {} ({algorithm})",
                        self.host_key_id
                    ),
                    Some(fingerprint),
                );
                Ok(true)
            }
            HostKeyStatus::Unknown => {
                if self.trust_host_key.as_deref() == Some(fingerprint.as_str()) {
                    let kh = Arc::clone(&self.known_hosts);
                    let host = self.host_key_id.clone();
                    let alg = algorithm.clone();
                    let fp = fingerprint.clone();
                    let save_res = tokio::task::spawn_blocking(move || kh.trust(&host, &alg, &fp))
                        .await
                        .map_err(|e| CoreError::Ssh(format!("known_hosts task failed: {e}")))
                        .and_then(|r| r);

                    match save_res {
                        Ok(_) => {
                            self.logger.record(
                                LogLevel::Info,
                                LogCategory::Ssh,
                                Some(self.session_id.clone()),
                                format!(
                                    "Trusted user-verified host key for {} ({algorithm})",
                                    self.host_key_id
                                ),
                                Some(fingerprint),
                            );
                            Ok(true)
                        }
                        Err(err) => {
                            *self.host_key_rejection.lock() = Some(err);
                            Ok(false)
                        }
                    }
                } else {
                    *self.host_key_rejection.lock() = Some(CoreError::HostKeyUnknown {
                        host: self.host_key_id.clone(),
                        algorithm,
                        fingerprint,
                    });
                    Ok(false)
                }
            }
            HostKeyStatus::Mismatch { expected, actual } => {
                if self.replace_host_key && self.trust_host_key.as_deref() == Some(actual.as_str())
                {
                    let kh = Arc::clone(&self.known_hosts);
                    let host = self.host_key_id.clone();
                    let alg = algorithm.clone();
                    let fp = actual.clone();
                    let save_res =
                        tokio::task::spawn_blocking(move || kh.replace_host(&host, &alg, &fp))
                            .await
                            .map_err(|e| CoreError::Ssh(format!("known_hosts task failed: {e}")))
                            .and_then(|r| r);

                    match save_res {
                        Ok(_) => {
                            self.logger.record(
                                LogLevel::Warn,
                                LogCategory::Ssh,
                                Some(self.session_id.clone()),
                                format!(
                                    "Replaced host key fingerprint for {} ({algorithm})",
                                    self.host_key_id
                                ),
                                Some(format!("old {expected} -> new {actual}")),
                            );
                            Ok(true)
                        }
                        Err(err) => {
                            *self.host_key_rejection.lock() = Some(err);
                            Ok(false)
                        }
                    }
                } else {
                    self.logger.error(
                        LogCategory::Ssh,
                        Some(self.session_id.clone()),
                        format!("Host key mismatch detected for {}", self.host_key_id),
                        Some(format!("expected {expected}, got {actual}")),
                    );
                    *self.host_key_rejection.lock() = Some(CoreError::HostKeyMismatch {
                        host: self.host_key_id.clone(),
                        algorithm,
                        expected,
                        actual,
                    });
                    Ok(false)
                }
            }
        }
    }

    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: Channel<Msg>,
        connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        let norm_addr = normalize_forward_bind_host(connected_address);
        let target = self
            .remote_forwards
            .get(&(norm_addr, connected_port))
            .map(|r| r.clone())
            .or_else(|| {
                self.remote_forwards
                    .get(&(String::new(), connected_port))
                    .map(|r| r.clone())
            })
            .or_else(|| {
                self.remote_forwards
                    .iter()
                    .find(|e| e.key().1 == connected_port)
                    .map(|e| e.value().clone())
            });

        let Some(target) = target else {
            return Ok(());
        };
        reply.accept().await;
        tokio::spawn(async move {
            target.active_connections.fetch_add(1, Ordering::Relaxed);
            let clean_host = strip_host_brackets(&target.target_host).to_string();
            let dial = tokio::select! {
                _ = target.cancel.cancelled() => None,
                res = tokio::time::timeout(
                    Duration::from_secs(15),
                    TcpStream::connect((clean_host.as_str(), target.target_port)),
                ) => res.ok().and_then(Result::ok),
            };
            if let Some(local_tcp) = dial {
                let _ = local_tcp.set_nodelay(true);
                relay(local_tcp, channel, &target.bytes_forwarded, &target.cancel).await;
            }
            target.active_connections.fetch_sub(1, Ordering::Relaxed);
        });
        Ok(())
    }

    async fn disconnected(
        &mut self,
        reason: DisconnectReason<Self::Error>,
    ) -> Result<(), Self::Error> {
        let desc = match &reason {
            DisconnectReason::ReceivedDisconnect(info) => {
                format!(
                    "Remote disconnected: {} ({:?})",
                    info.message, info.reason_code
                )
            }
            DisconnectReason::Error(e) => format!("Transport closed: {e}"),
        };
        self.logger
            .info(LogCategory::Ssh, Some(self.session_id.clone()), desc);
        if let Some(ref cb) = self.on_disconnected {
            cb(&self.session_id);
        }
        Ok(())
    }
}
