use crate::error::{CoreError, CoreResult};
use crate::logging::LogService;
use crate::models::{LogCategory, TunnelCreateRequest, TunnelDirection, TunnelInfo};
use crate::ssh::handler::RemoteForwardTarget;
use crate::ssh::proxy::{read_socks5_target, strip_host_brackets};
use crate::ssh::session::SshSession;
use chrono::Utc;
use dashmap::DashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream};
use tokio_util::io::InspectWriter;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub(super) async fn relay(
    tcp: TcpStream,
    channel: russh::Channel<russh::client::Msg>,
    bytes: &AtomicU64,
    cancel: &CancellationToken,
) {
    // Count each successful write once, even on long-lived or interrupted connections.
    let count = |chunk: &[u8]| {
        bytes.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    };
    let mut socket = InspectWriter::new(tcp, count);
    let mut stream = InspectWriter::new(channel.into_stream(), count);
    tokio::select! {
        _ = cancel.cancelled() => {}
        _ = tokio::io::copy_bidirectional(&mut socket, &mut stream) => {}
    }
}

struct ActiveTunnel {
    id: String,
    session_id: String,
    label: String,
    direction: TunnelDirection,
    bind_host: String,
    bind_port: u16,
    target_host: String,
    target_port: u16,
    active_connections: Arc<AtomicU64>,
    bytes_forwarded: Arc<AtomicU64>,
    created_at: String,
    cancel: CancellationToken,
    session: Arc<SshSession>,
    stop_lock: Arc<tokio::sync::Mutex<()>>,
}

impl ActiveTunnel {
    fn to_info(&self) -> TunnelInfo {
        TunnelInfo {
            id: self.id.clone(),
            session_id: self.session_id.clone(),
            label: self.label.clone(),
            direction: self.direction,
            bind_host: self.bind_host.clone(),
            bind_port: self.bind_port,
            target_host: self.target_host.clone(),
            target_port: self.target_port,
            active_connections: self.active_connections.load(Ordering::Relaxed),
            bytes_forwarded: self.bytes_forwarded.load(Ordering::Relaxed),
            created_at: self.created_at.clone(),
        }
    }
}

/// Manages active Local (`-L`), Remote (`-R`), and Dynamic SOCKS5 (`-D`) port forwarding tunnels.
pub struct TunnelManager {
    tunnels: Arc<DashMap<String, ActiveTunnel>>,
}

impl TunnelManager {
    pub fn new() -> Self {
        Self {
            tunnels: Arc::new(DashMap::new()),
        }
    }

    pub async fn start_tunnel(
        &self,
        session: Arc<SshSession>,
        req: TunnelCreateRequest,
        logger: Arc<LogService>,
    ) -> CoreResult<TunnelInfo> {
        if session.has_exited() {
            return Err(CoreError::Ssh("Session closed".into()));
        }
        let bind_host = if req.bind_host.trim().is_empty() {
            "127.0.0.1".to_string()
        } else {
            strip_host_brackets(&req.bind_host).to_string()
        };

        if req.direction != TunnelDirection::Dynamic
            && (req.target_host.trim().is_empty() || req.target_port == 0)
        {
            return Err(CoreError::InvalidInput(
                "Target host and port are required for local/remote forwarding".into(),
            ));
        }

        let id = Uuid::new_v4().to_string();
        let active_connections = Arc::new(AtomicU64::new(0));
        let bytes_forwarded = Arc::new(AtomicU64::new(0));
        let cancel = CancellationToken::new();

        let (actual_bind_port, label) = match req.direction {
            TunnelDirection::Local => {
                let listener = TcpListener::bind((bind_host.as_str(), req.bind_port))
                    .await
                    .map_err(|e| {
                        CoreError::Ssh(format!(
                            "Failed to bind local port {bind_host}:{}: {e}",
                            req.bind_port
                        ))
                    })?;
                let local_port = listener.local_addr()?.port();
                let target_host = strip_host_brackets(&req.target_host).to_string();
                let target_port = req.target_port;

                let sess = Arc::clone(&session);
                let token = cancel.clone();
                let conns = Arc::clone(&active_connections);
                let bytes = Arc::clone(&bytes_forwarded);
                let th = target_host.clone();
                let tunnels_ref = Arc::clone(&self.tunnels);
                let tid = id.clone();

                tokio::spawn(async move {
                    let mut consecutive_errs = 0u32;
                    loop {
                        tokio::select! {
                            _ = token.cancelled() => break,
                            accepted = listener.accept() => {
                                let (tcp, peer) = match accepted {
                                    Ok(pair) => {
                                        consecutive_errs = 0;
                                        pair
                                    }
                                    Err(_) => {
                                        consecutive_errs += 1;
                                        if consecutive_errs >= 10 {
                                            break;
                                        }
                                        tokio::time::sleep(Duration::from_millis(50)).await;
                                        continue;
                                    }
                                };
                                let _ = tcp.set_nodelay(true);
                                let sess = Arc::clone(&sess);
                                let th = th.clone();
                                let conns = Arc::clone(&conns);
                                let bytes = Arc::clone(&bytes);
                                let child_cancel = token.clone();
                                tokio::spawn(async move {
                                    conns.fetch_add(1, Ordering::Relaxed);
                                    let peer_ip = peer.ip().to_string();
                                    let ch_opt = tokio::select! {
                                        _ = child_cancel.cancelled() => None,
                                        res = sess.open_direct_tcpip(&th, target_port, &peer_ip, peer.port()) => res.ok(),
                                    };
                                    if let Some(ch) = ch_opt {
                                        relay(tcp, ch, &bytes, &child_cancel).await;
                                    }
                                    conns.fetch_sub(1, Ordering::Relaxed);
                                });
                            }
                        }
                    }
                    tunnels_ref.remove(&tid);
                });

                let lbl = if req.label.trim().is_empty() {
                    format!("L :{local_port} → {target_host}:{target_port}")
                } else {
                    req.label.trim().to_string()
                };
                (local_port, lbl)
            }
            TunnelDirection::Dynamic => {
                let listener = TcpListener::bind((bind_host.as_str(), req.bind_port))
                    .await
                    .map_err(|e| {
                        CoreError::Ssh(format!(
                            "Failed to bind SOCKS5 port {bind_host}:{}: {e}",
                            req.bind_port
                        ))
                    })?;
                let local_port = listener.local_addr()?.port();

                let sess = Arc::clone(&session);
                let token = cancel.clone();
                let conns = Arc::clone(&active_connections);
                let bytes = Arc::clone(&bytes_forwarded);
                let tunnels_ref = Arc::clone(&self.tunnels);
                let tid = id.clone();

                tokio::spawn(async move {
                    let mut consecutive_errs = 0u32;
                    loop {
                        tokio::select! {
                            _ = token.cancelled() => break,
                            accepted = listener.accept() => {
                                let (mut tcp, peer) = match accepted {
                                    Ok(pair) => {
                                        consecutive_errs = 0;
                                        pair
                                    }
                                    Err(_) => {
                                        consecutive_errs += 1;
                                        if consecutive_errs >= 10 {
                                            break;
                                        }
                                        tokio::time::sleep(Duration::from_millis(50)).await;
                                        continue;
                                    }
                                };
                                let _ = tcp.set_nodelay(true);
                                let sess = Arc::clone(&sess);
                                let conns = Arc::clone(&conns);
                                let bytes = Arc::clone(&bytes);
                                let child_cancel = token.clone();
                                tokio::spawn(async move {
                                    conns.fetch_add(1, Ordering::Relaxed);
                                    let target_opt = tokio::select! {
                                        _ = child_cancel.cancelled() => None,
                                        res = tokio::time::timeout(Duration::from_secs(15), read_socks5_target(&mut tcp)) => {
                                            res.ok().and_then(Result::ok)
                                        }
                                    };
                                    if let Some((dst_host, dst_port)) = target_opt {
                                        let peer_ip = peer.ip().to_string();
                                        let ch_res = tokio::select! {
                                            _ = child_cancel.cancelled() => None,
                                            res = sess.open_direct_tcpip(&dst_host, dst_port, &peer_ip, peer.port()) => Some(res),
                                        };
                                        match ch_res {
                                            Some(Ok(ch)) => {
                                                if tcp.write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await.is_ok() {
                                                    relay(tcp, ch, &bytes, &child_cancel).await;
                                                }
                                            }
                                            Some(Err(_)) => {
                                                let _ = tcp.write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await;
                                            }
                                            None => {}
                                        }
                                    }
                                    conns.fetch_sub(1, Ordering::Relaxed);
                                });
                            }
                        }
                    }
                    tunnels_ref.remove(&tid);
                });

                let lbl = if req.label.trim().is_empty() {
                    format!("SOCKS5 :{local_port}")
                } else {
                    req.label.trim().to_string()
                };
                (local_port, lbl)
            }
            TunnelDirection::Remote => {
                let target_host = strip_host_brackets(&req.target_host).to_string();
                let target_port = req.target_port;
                let remote_port = session
                    .start_remote_forward(
                        &bind_host,
                        req.bind_port,
                        RemoteForwardTarget {
                            target_host: target_host.clone(),
                            target_port,
                            active_connections: Arc::clone(&active_connections),
                            bytes_forwarded: Arc::clone(&bytes_forwarded),
                            cancel: cancel.clone(),
                        },
                    )
                    .await?;
                let lbl = if req.label.trim().is_empty() {
                    format!("R :{remote_port} → {target_host}:{target_port}")
                } else {
                    req.label.trim().to_string()
                };
                (remote_port, lbl)
            }
        };

        let tunnel = ActiveTunnel {
            id: id.clone(),
            session_id: session.info.session_id.clone(),
            label: label.clone(),
            direction: req.direction,
            bind_host,
            bind_port: actual_bind_port,
            target_host: strip_host_brackets(&req.target_host).to_string(),
            target_port: req.target_port,
            active_connections,
            bytes_forwarded,
            created_at: Utc::now().to_rfc3339(),
            cancel,
            session,
            stop_lock: Default::default(),
        };
        let info = tunnel.to_info();
        let live = Arc::clone(&tunnel.session);
        self.tunnels.insert(id.clone(), tunnel);
        if live.has_exited() {
            if let Some((_, tunnel)) = self.tunnels.remove(&id) {
                tunnel.cancel.cancel();
            }
            return Err(CoreError::Ssh("Session closed".into()));
        }

        logger.info(
            LogCategory::Ssh,
            Some(info.session_id.clone()),
            format!("Started tunnel: {label}"),
        );

        Ok(info)
    }

    pub fn list_tunnels(&self, session_id: Option<&str>) -> Vec<TunnelInfo> {
        let mut out: Vec<TunnelInfo> = self
            .tunnels
            .iter()
            .filter(|e| {
                session_id
                    .map(|sid| e.value().session_id == sid)
                    .unwrap_or(true)
            })
            .map(|e| e.value().to_info())
            .collect();
        out.sort_by(|a, b| a.created_at.cmp(&b.created_at));
        out
    }

    pub async fn stop_tunnel(&self, tunnel_id: &str, logger: &LogService) -> CoreResult<bool> {
        let Some(lock) = self.tunnels.get(tunnel_id).map(|t| t.stop_lock.clone()) else {
            return Ok(false);
        };
        let _guard = lock.lock().await;
        // Keep the entry visible and retryable until the server acknowledges cancellation.
        let remote = self.tunnels.get(tunnel_id).and_then(|t| {
            (t.direction == TunnelDirection::Remote)
                .then(|| (t.session.clone(), t.bind_host.clone(), t.bind_port))
        });
        if let Some((session, host, port)) = remote {
            session.stop_remote_forward(&host, port).await?;
        }
        let Some((_, tunnel)) = self.tunnels.remove(tunnel_id) else {
            return Ok(false);
        };
        tunnel.cancel.cancel();
        logger.info(
            LogCategory::Ssh,
            Some(tunnel.session_id),
            format!("Stopped tunnel: {}", tunnel.label),
        );
        Ok(true)
    }

    pub async fn stop_session_tunnels(&self, session_id: &str) {
        let ids: Vec<String> = self
            .tunnels
            .iter()
            .filter(|e| e.value().session_id == session_id)
            .map(|e| e.key().clone())
            .collect();
        for id in ids {
            if let Some((_, tunnel)) = self.tunnels.remove(&id) {
                tunnel.cancel.cancel();
                if tunnel.direction == TunnelDirection::Remote {
                    let _ = tunnel
                        .session
                        .stop_remote_forward(&tunnel.bind_host, tunnel.bind_port)
                        .await;
                }
            }
        }
    }

    pub async fn stop_all(&self) {
        let ids: Vec<String> = self.tunnels.iter().map(|e| e.key().clone()).collect();
        for id in ids {
            if let Some((_, tunnel)) = self.tunnels.remove(&id) {
                tunnel.cancel.cancel();
            }
        }
    }
}

impl Default for TunnelManager {
    fn default() -> Self {
        Self::new()
    }
}
