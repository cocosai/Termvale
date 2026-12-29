use crate::crypto::SecretVault;
use crate::error::{CoreError, CoreResult};
use crate::keys::{KeyManager, is_likely_encrypted_key};
use crate::logging::LogService;
use crate::models::{
    AuthType, ConnectRequest, LogCategory, ProxyConfig, ProxyConfigInput, ProxyType, SessionInfo,
    StoredHost,
};
use crate::ssh::handler::{AetherSshHandler, RemoteForwardKey, RemoteForwardTarget};
use crate::ssh::proxy::{
    connect_tcp_direct, connect_via_http_proxy, connect_via_socks5_proxy, format_host_port,
    strip_host_brackets,
};
use crate::ssh::session::{SessionEventSink, SessionExitHook, SshSession};
use crate::storage::{DataStore, KnownHostsStore};
use chrono::Utc;
use dashmap::DashMap;
use parking_lot::Mutex;
use russh::client::{self, AuthResult, Config, Handle, KeyboardInteractiveAuthResponse};
use russh::keys::{Algorithm, HashAlg, PrivateKey, PrivateKeyWithHashAlg};
use russh::{Disconnect, MethodKind};
use std::borrow::Cow;
use std::collections::HashSet;
use std::net::IpAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;
use zeroize::Zeroizing;

const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
const AUTH_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_JUMP_DEPTH: usize = 3;

type DialResult = CoreResult<(
    Handle<AetherSshHandler>,
    Vec<Arc<Handle<AetherSshHandler>>>,
    Option<IpAddr>,
)>;
type BoxDialFuture<'a> = Pin<Box<dyn std::future::Future<Output = DialResult> + Send + 'a>>;

pub struct SshManager {
    sessions: DashMap<String, Arc<SshSession>>,
}

struct ResolvedProxy {
    proxy_type: ProxyType,
    jump_host_id: Option<String>,
    host: Option<String>,
    port: Option<u16>,
    username: Option<String>,
    password: Option<Zeroizing<String>>,
}

async fn disconnect_handles_gracefully(handles: Vec<Arc<Handle<AetherSshHandler>>>) {
    // Disconnect inner jump hosts before outer transport handles.
    for h in handles.into_iter().rev() {
        let _ = tokio::time::timeout(
            Duration::from_secs(2),
            h.disconnect(Disconnect::ByApplication, "Connection aborted", "en"),
        )
        .await;
    }
}

impl SshManager {
    pub fn new() -> Self {
        Self {
            sessions: DashMap::new(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn connect(
        &self,
        req: ConnectRequest,
        store: Arc<DataStore>,
        vault: Arc<SecretVault>,
        known_hosts: Arc<KnownHostsStore>,
        logger: Arc<LogService>,
        sink: SessionEventSink,
        on_session_closed: Option<SessionExitHook>,
    ) -> CoreResult<SessionInfo> {
        let saved_host = req.host_id.as_deref().and_then(|id| store.get_host(id));
        let settings = store.get_settings();

        let hostname = req
            .hostname
            .clone()
            .or_else(|| saved_host.as_ref().map(|h| h.hostname.clone()))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| CoreError::InvalidInput("Hostname is required".into()))?;
        let port = req
            .port
            .or_else(|| saved_host.as_ref().map(|h| h.port))
            .unwrap_or(settings.default_port);
        let username = req
            .username
            .clone()
            .filter(|u| !u.trim().is_empty())
            .or_else(|| {
                saved_host
                    .as_ref()
                    .map(|h| h.username.clone())
                    .filter(|u| !u.trim().is_empty())
            })
            .ok_or_else(|| CoreError::AuthFailed("USERNAME_REQUIRED".into()))?;
        let auth_type = req
            .auth_type
            .or_else(|| saved_host.as_ref().map(|h| h.auth_type))
            .unwrap_or(AuthType::Password);
        let keepalive_secs = req
            .keepalive_secs
            .or_else(|| saved_host.as_ref().map(|h| h.keepalive_secs))
            .unwrap_or(settings.default_keepalive_secs);
        let label = saved_host
            .as_ref()
            .map(|h| h.name.clone())
            .unwrap_or_else(|| format!("{username}@{hostname}"));

        let session_id = Uuid::new_v4().to_string();
        let host_key_id = format_host_port(&hostname, port);
        let remote_forwards = Arc::new(DashMap::<RemoteForwardKey, RemoteForwardTarget>::new());

        let proxy = resolve_proxy(
            req.proxy.as_ref(),
            saved_host.as_ref().map(|h| &h.proxy),
            &vault,
        )?;

        logger.info(
            LogCategory::Ssh,
            Some(session_id.clone()),
            format!("Connecting to {username}@{host_key_id}"),
        );

        let mut visited_jumps = HashSet::new();
        if let Some(ref hid) = req.host_id {
            visited_jumps.insert(hid.clone());
        }

        let (mut handle, jump_handles, target_ip) = self
            .dial_and_handshake(
                &session_id,
                &hostname,
                port,
                keepalive_secs,
                &proxy,
                req.trust_host_key.clone(),
                req.replace_host_key,
                Arc::clone(&remote_forwards),
                on_session_closed.clone(),
                Arc::clone(&store),
                Arc::clone(&vault),
                Arc::clone(&known_hosts),
                Arc::clone(&logger),
                &mut visited_jumps,
                0,
            )
            .await?;

        if let Err(err) = authenticate_handle(
            &mut handle,
            &session_id,
            &hostname,
            &username,
            auth_type,
            req.password.as_deref(),
            req.key_id.as_deref(),
            req.identity_file.as_deref(),
            req.key_passphrase.as_deref(),
            req.otp_code.as_deref(),
            saved_host.as_ref(),
            &store,
            &vault,
            &logger,
        )
        .await
        {
            let _ = tokio::time::timeout(
                Duration::from_secs(2),
                handle.disconnect(Disconnect::ByApplication, "Auth failed", "en"),
            )
            .await;
            disconnect_handles_gracefully(jump_handles).await;
            return Err(err);
        }

        let info = SessionInfo {
            session_id: session_id.clone(),
            host_id: saved_host.as_ref().map(|h| h.id.clone()),
            label,
            hostname: hostname.clone(),
            port,
            username: username.clone(),
            connected_at: Utc::now().to_rfc3339(),
        };

        let jump_handles_backup = jump_handles.clone();
        let session = match SshSession::start_pty(
            info.clone(),
            target_ip,
            handle,
            jump_handles,
            remote_forwards,
            req.cols,
            req.rows,
            sink,
            on_session_closed,
        )
        .await
        {
            Ok(s) => Arc::new(s),
            Err(err) => {
                disconnect_handles_gracefully(jump_handles_backup).await;
                return Err(err);
            }
        };

        self.sessions
            .insert(session_id.clone(), Arc::clone(&session));
        // Prevent zombie session if shell closed before `insert` ran.
        if session.has_exited() {
            self.sessions.remove(&session_id);
            tokio::spawn(async move {
                session.disconnect().await;
            });
        }

        if let Some(ref h) = saved_host {
            let store_bg = Arc::clone(&store);
            let hid = h.id.clone();
            tokio::task::spawn_blocking(move || {
                let _ = store_bg.touch_host_connected(&hid);
            });
        }

        logger.info(
            LogCategory::Ssh,
            Some(session_id),
            format!("Connected to {username}@{host_key_id}"),
        );

        Ok(info)
    }

    #[allow(clippy::too_many_arguments)]
    fn dial_and_handshake<'a>(
        &'a self,
        session_id: &'a str,
        hostname: &'a str,
        port: u16,
        keepalive_secs: u64,
        proxy: &'a ResolvedProxy,
        trust_host_key: Option<String>,
        replace_host_key: bool,
        remote_forwards: Arc<DashMap<RemoteForwardKey, RemoteForwardTarget>>,
        on_disconnected: Option<SessionExitHook>,
        store: Arc<DataStore>,
        vault: Arc<SecretVault>,
        known_hosts: Arc<KnownHostsStore>,
        logger: Arc<LogService>,
        visited_jumps: &'a mut HashSet<String>,
        depth: usize,
    ) -> BoxDialFuture<'a> {
        Box::pin(async move {
            let host_key_id = format_host_port(hostname, port);
            let known_algs = known_hosts.known_algorithms_for_host(&host_key_id);
            let config = build_ssh_config(keepalive_secs, &known_algs);
            let host_key_rejection = Arc::new(Mutex::new(None));
            let handler = AetherSshHandler {
                session_id: session_id.to_string(),
                host_key_id: host_key_id.clone(),
                known_hosts: Arc::clone(&known_hosts),
                logger: Arc::clone(&logger),
                trust_host_key: trust_host_key.clone(),
                replace_host_key,
                host_key_rejection: Arc::clone(&host_key_rejection),
                remote_forwards,
                on_disconnected,
            };

            let mut jump_handles = Vec::new();
            // Never resolve proxied names locally or attribute a jump/proxy peer to the target.
            let mut target_ip = strip_host_brackets(hostname).parse::<IpAddr>().ok();

            let connect_res = match proxy.proxy_type {
                ProxyType::None => {
                    let stream =
                        tokio::time::timeout(HANDSHAKE_TIMEOUT, connect_tcp_direct(hostname, port))
                            .await
                            .map_err(|_| {
                                CoreError::Timeout(format!(
                                    "Connection timed out after 15s ({host_key_id})"
                                ))
                            })??;
                    target_ip = stream.peer_addr().ok().map(|peer| peer.ip()).or(target_ip);
                    tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        client::connect_stream(Arc::new(config), stream, handler),
                    )
                    .await
                }
                ProxyType::Http => {
                    let ph = proxy
                        .host
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            CoreError::InvalidInput("HTTP proxy host is required".into())
                        })?;
                    let pp = proxy.port.unwrap_or(8080);
                    let stream = tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        connect_via_http_proxy(
                            ph,
                            pp,
                            proxy.username.as_deref(),
                            proxy.password.as_deref().map(String::as_str),
                            hostname,
                            port,
                        ),
                    )
                    .await
                    .map_err(|_| {
                        CoreError::Timeout(format!("HTTP proxy timed out after 15s ({ph}:{pp})"))
                    })??;
                    tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        client::connect_stream(Arc::new(config), stream, handler),
                    )
                    .await
                }
                ProxyType::Socks5 => {
                    let ph = proxy
                        .host
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            CoreError::InvalidInput("SOCKS5 proxy host is required".into())
                        })?;
                    let pp = proxy.port.unwrap_or(1080);
                    let stream = tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        connect_via_socks5_proxy(
                            ph,
                            pp,
                            proxy.username.as_deref(),
                            proxy.password.as_deref().map(String::as_str),
                            hostname,
                            port,
                        ),
                    )
                    .await
                    .map_err(|_| {
                        CoreError::Timeout(format!("SOCKS5 proxy timed out after 15s ({ph}:{pp})"))
                    })??;
                    tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        client::connect_stream(Arc::new(config), stream, handler),
                    )
                    .await
                }
                ProxyType::JumpHost => {
                    if depth >= MAX_JUMP_DEPTH {
                        return Err(CoreError::InvalidInput(
                            "Jump host chain exceeds maximum depth of 3".into(),
                        ));
                    }
                    let jump_id = proxy
                        .jump_host_id
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            CoreError::InvalidInput("Jump host selection is required".into())
                        })?;
                    if !visited_jumps.insert(jump_id.to_string()) {
                        return Err(CoreError::InvalidInput(
                            "Circular jump host configuration detected".into(),
                        ));
                    }
                    let jump_host = store.get_host(jump_id).ok_or_else(|| {
                        CoreError::NotFound(format!("Jump host '{jump_id}' not found"))
                    })?;
                    if jump_host.username.trim().is_empty() {
                        return Err(CoreError::AuthFailed("USERNAME_REQUIRED".into()));
                    }
                    let jump_proxy = resolve_proxy(None, Some(&jump_host.proxy), &vault)?;
                    // Pass trust_host_key & replace_host_key through so matching jump-host fingerprints
                    // can be trusted interactively (a non-matching fingerprint simply won't match!).
                    let (mut jump_handle, mut nested, _) = self
                        .dial_and_handshake(
                            session_id,
                            &jump_host.hostname,
                            jump_host.port,
                            jump_host.keepalive_secs,
                            &jump_proxy,
                            trust_host_key.clone(),
                            replace_host_key,
                            Arc::new(DashMap::new()),
                            None,
                            Arc::clone(&store),
                            Arc::clone(&vault),
                            Arc::clone(&known_hosts),
                            Arc::clone(&logger),
                            visited_jumps,
                            depth + 1,
                        )
                        .await?;

                    if let Err(err) = authenticate_handle(
                        &mut jump_handle,
                        session_id,
                        &jump_host.hostname,
                        &jump_host.username,
                        jump_host.auth_type,
                        None,
                        jump_host.key_id.as_deref(),
                        jump_host.identity_file.as_deref(),
                        None,
                        None,
                        Some(&jump_host),
                        &store,
                        &vault,
                        &logger,
                    )
                    .await
                    {
                        let _ = tokio::time::timeout(
                            Duration::from_secs(2),
                            jump_handle.disconnect(
                                Disconnect::ByApplication,
                                "Jump auth failed",
                                "en",
                            ),
                        )
                        .await;
                        disconnect_handles_gracefully(nested).await;
                        return Err(err);
                    }

                    let target_host_clean = strip_host_brackets(hostname);
                    let channel = match tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        jump_handle.channel_open_direct_tcpip(
                            target_host_clean,
                            port as u32,
                            "127.0.0.1",
                            0,
                        ),
                    )
                    .await
                    {
                        Ok(Ok(ch)) => ch,
                        Ok(Err(e)) => {
                            let _ = tokio::time::timeout(
                                Duration::from_secs(2),
                                jump_handle.disconnect(
                                    Disconnect::ByApplication,
                                    "Forward failed",
                                    "en",
                                ),
                            )
                            .await;
                            disconnect_handles_gracefully(nested).await;
                            return Err(CoreError::Ssh(format!(
                                "Jump host '{}' failed to forward to {host_key_id}: {e}",
                                jump_host.name
                            )));
                        }
                        Err(_) => {
                            let _ = tokio::time::timeout(
                                Duration::from_secs(2),
                                jump_handle.disconnect(
                                    Disconnect::ByApplication,
                                    "Forward timeout",
                                    "en",
                                ),
                            )
                            .await;
                            disconnect_handles_gracefully(nested).await;
                            return Err(CoreError::Timeout(format!(
                                "Jump host channel to {host_key_id} timed out"
                            )));
                        }
                    };

                    jump_handles.append(&mut nested);
                    jump_handles.push(Arc::new(jump_handle));

                    tokio::time::timeout(
                        HANDSHAKE_TIMEOUT,
                        client::connect_stream(Arc::new(config), channel.into_stream(), handler),
                    )
                    .await
                }
            };

            match connect_res {
                Ok(Ok(handle)) => Ok((handle, jump_handles, target_ip)),
                Ok(Err(e)) => {
                    disconnect_handles_gracefully(jump_handles).await;
                    if let Some(kh_err) = host_key_rejection.lock().take() {
                        return Err(kh_err);
                    }
                    logger.error(
                        LogCategory::Ssh,
                        Some(session_id.to_string()),
                        format!("SSH handshake failed for {host_key_id}"),
                        Some(e.to_string()),
                    );
                    Err(CoreError::Ssh(format!("Handshake failed: {e}")))
                }
                Err(_) => {
                    disconnect_handles_gracefully(jump_handles).await;
                    if let Some(kh_err) = host_key_rejection.lock().take() {
                        return Err(kh_err);
                    }
                    Err(CoreError::Timeout(format!(
                        "SSH handshake timed out after 15s ({host_key_id})"
                    )))
                }
            }
        })
    }

    pub fn get(&self, session_id: &str) -> CoreResult<Arc<SshSession>> {
        self.sessions
            .get(session_id)
            .map(|r| Arc::clone(r.value()))
            .ok_or_else(|| CoreError::NotFound(format!("Session {session_id} not found")))
    }

    pub fn remove_silent(&self, session_id: &str) -> Option<Arc<SshSession>> {
        self.sessions.remove(session_id).map(|(_, s)| s)
    }

    pub fn list(&self) -> Vec<SessionInfo> {
        self.sessions
            .iter()
            .map(|r| r.value().info.clone())
            .collect()
    }

    pub async fn disconnect(&self, session_id: &str, logger: &LogService) -> CoreResult<()> {
        if let Some((_, session)) = self.sessions.remove(session_id) {
            session.disconnect().await;
            logger.info(
                LogCategory::Ssh,
                Some(session_id.to_string()),
                format!(
                    "Disconnected from {}@{}:{}",
                    session.info.username, session.info.hostname, session.info.port
                ),
            );
        }
        Ok(())
    }

    /// Disconnects all active sessions concurrently so one stalled server cannot exhaust app exit budget.
    pub async fn disconnect_all(&self) {
        let keys: Vec<String> = self.sessions.iter().map(|e| e.key().clone()).collect();
        let mut set = tokio::task::JoinSet::new();
        for id in keys {
            if let Some((_, sess)) = self.sessions.remove(&id) {
                set.spawn(async move {
                    sess.disconnect().await;
                });
            }
        }
        while set.join_next().await.is_some() {}
    }
}

impl Default for SshManager {
    fn default() -> Self {
        Self::new()
    }
}

fn build_ssh_config(keepalive_secs: u64, preferred_host_algs: &[String]) -> Config {
    let mut config = Config {
        inactivity_timeout: Some(Duration::from_secs(3600)),
        keepalive_interval: if keepalive_secs > 0 {
            Some(Duration::from_secs(keepalive_secs))
        } else {
            None
        },
        keepalive_max: 4,
        ..Default::default()
    };
    if !preferred_host_algs.is_empty() {
        let mut ordered: Vec<Algorithm> = Vec::new();
        for name in preferred_host_algs {
            if let Ok(alg) = name.parse::<Algorithm>() {
                if matches!(alg, Algorithm::Rsa { .. }) {
                    // `PublicKey::algorithm()` always formats RSA keys as "ssh-rsa".
                    // Expand to strong SHA-2 RSA signature algorithms first so we never downgrade
                    // to SHA-1 `ssh-rsa` or trigger false mismatches on OpenSSH 8.8+.
                    for rsa_alg in [
                        Algorithm::Rsa {
                            hash: Some(HashAlg::Sha512),
                        },
                        Algorithm::Rsa {
                            hash: Some(HashAlg::Sha256),
                        },
                        Algorithm::Rsa { hash: None },
                    ] {
                        if !ordered.contains(&rsa_alg) {
                            ordered.push(rsa_alg);
                        }
                    }
                } else if !ordered.contains(&alg) {
                    ordered.push(alg);
                }
            }
        }
        if !ordered.is_empty() {
            for existing in config.preferred.key.iter() {
                if !ordered.contains(existing) {
                    ordered.push(existing.clone());
                }
            }
            config.preferred.key = Cow::Owned(ordered);
        }
    }
    config.window_size = 4 * 1024 * 1024;
    config.maximum_packet_size = 65535;
    config.nodelay = true;
    config
}

fn resolve_proxy(
    override_input: Option<&ProxyConfigInput>,
    saved: Option<&ProxyConfig>,
    vault: &SecretVault,
) -> CoreResult<ResolvedProxy> {
    if let Some(inp) = override_input {
        let password = match inp.password.as_deref() {
            Some(p) if !p.is_empty() => Some(Zeroizing::new(p.to_string())),
            _ if inp.clear_password => None,
            _ => match saved.and_then(|s| s.encrypted_password.as_deref()) {
                Some(enc) => Some(vault.decrypt_zeroizing(enc)?),
                None => None,
            },
        };
        return Ok(ResolvedProxy {
            proxy_type: inp.proxy_type,
            jump_host_id: inp.jump_host_id.clone(),
            host: inp.host.clone(),
            port: inp.port,
            username: inp.username.clone(),
            password,
        });
    }

    if let Some(s) = saved {
        let password = match s.encrypted_password.as_deref() {
            Some(enc) => Some(vault.decrypt_zeroizing(enc)?),
            None => None,
        };
        return Ok(ResolvedProxy {
            proxy_type: s.proxy_type,
            jump_host_id: s.jump_host_id.clone(),
            host: s.host.clone(),
            port: s.port,
            username: s.username.clone(),
            password,
        });
    }

    Ok(ResolvedProxy {
        proxy_type: ProxyType::None,
        jump_host_id: None,
        host: None,
        port: None,
        username: None,
        password: None,
    })
}

async fn authenticate_pubkey_with_rsa_hash(
    handle: &mut Handle<AetherSshHandler>,
    username: &str,
    private_key: PrivateKey,
) -> CoreResult<AuthResult> {
    let hash_alg = match private_key.algorithm() {
        Algorithm::Rsa { .. } => {
            tokio::time::timeout(Duration::from_secs(5), handle.best_supported_rsa_hash())
                .await
                .ok()
                .and_then(Result::ok)
                .flatten()
                .flatten()
        }
        _ => None,
    };

    tokio::time::timeout(
        AUTH_TIMEOUT,
        handle.authenticate_publickey(
            username.to_string(),
            PrivateKeyWithHashAlg::new(Arc::new(private_key), hash_alg),
        ),
    )
    .await
    .map_err(|_| CoreError::Timeout("Public key authentication timed out".into()))?
    .map_err(|e| CoreError::AuthFailed(e.to_string()))
}

/// Runs safe keyboard-interactive auth (handles password prompts, multi-round PAM banners,
/// and 2FA/OTP challenges without leaking SSH passwords into unrecognized prompts).
async fn run_keyboard_interactive(
    handle: &mut Handle<AetherSshHandler>,
    username: &str,
    password: Option<&str>,
    otp_code: Option<&str>,
) -> CoreResult<bool> {
    let Ok(Ok(mut ki)) = tokio::time::timeout(
        AUTH_TIMEOUT,
        handle.authenticate_keyboard_interactive_start(username.to_string(), None),
    )
    .await
    else {
        return Ok(false);
    };

    let mut password_remaining = password.filter(|p| !p.is_empty());
    let had_password = password_remaining.is_some();
    let mut otp_remaining = otp_code.map(str::trim).filter(|c| !c.is_empty());

    for _round in 0..8 {
        match ki {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                if prompts.is_empty() {
                    match tokio::time::timeout(
                        AUTH_TIMEOUT,
                        handle.authenticate_keyboard_interactive_respond(vec![]),
                    )
                    .await
                    {
                        Ok(Ok(next)) => {
                            if matches!(next, KeyboardInteractiveAuthResponse::Success) {
                                return Ok(true);
                            }
                            ki = next;
                        }
                        _ => return Ok(false),
                    }
                    continue;
                }

                let mut responses = Vec::with_capacity(prompts.len());
                for p in &prompts {
                    let lower = p.prompt.to_ascii_lowercase();
                    let is_otp = lower.contains("verification")
                        || lower.contains("otp")
                        || lower.contains("token")
                        || lower.contains("authenticator")
                        || lower.contains("2fa")
                        || lower.contains("one-time")
                        || lower.contains("passcode")
                        || lower.contains("pin")
                        || lower.contains("duo")
                        || lower.contains("code")
                        || p.prompt.contains("验证")
                        || p.prompt.contains("动态");

                    // Only auto-fill explicit password prompts (NEVER blindly fill arbitrary echo=false prompts!).
                    let is_explicit_password = !is_otp
                        && (lower.contains("password")
                            || lower.contains("passphrase")
                            || p.prompt.contains("密码"));

                    if is_explicit_password {
                        if let Some(pwd) = password_remaining.take() {
                            responses.push(pwd.to_string());
                        } else if had_password {
                            // Server re-prompted "Password:" after rejecting our supplied password;
                            // fail cleanly as wrong password instead of emitting a fake OTP prompt!
                            return Ok(false);
                        } else if let Some(otp) = otp_remaining.take() {
                            responses.push(otp.to_string());
                        } else {
                            return Err(CoreError::AuthFailed(format!(
                                "OTP_REQUIRED:{}",
                                p.prompt.trim()
                            )));
                        }
                    } else if let Some(otp) = otp_remaining.take() {
                        responses.push(otp.to_string());
                    } else {
                        return Err(CoreError::AuthFailed(format!(
                            "OTP_REQUIRED:{}",
                            p.prompt.trim()
                        )));
                    }
                }

                match tokio::time::timeout(
                    AUTH_TIMEOUT,
                    handle.authenticate_keyboard_interactive_respond(responses),
                )
                .await
                {
                    Ok(Ok(KeyboardInteractiveAuthResponse::Success)) => return Ok(true),
                    Ok(Ok(next)) => ki = next,
                    _ => return Ok(false),
                }
            }
        }
    }

    Ok(false)
}

fn resolve_effective_key_id<'a>(
    req_key_id: Option<&'a str>,
    saved_host: Option<&'a StoredHost>,
) -> Option<&'a str> {
    match req_key_id {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => saved_host
            .and_then(|h| h.key_id.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty()),
    }
}

fn resolve_effective_identity_file(
    req_identity_file: Option<&str>,
    saved_host: Option<&StoredHost>,
) -> Option<String> {
    match req_identity_file {
        // Explicit `Some("")` means auto-try `~/.ssh` instead of falling back to the saved identity.
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        None => saved_host
            .and_then(|h| h.identity_file.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
    }
}

#[allow(clippy::too_many_arguments)]
async fn authenticate_handle(
    handle: &mut Handle<AetherSshHandler>,
    session_id: &str,
    hostname: &str,
    username: &str,
    auth_type: AuthType,
    req_password: Option<&str>,
    req_key_id: Option<&str>,
    req_identity_file: Option<&str>,
    req_key_passphrase: Option<&str>,
    req_otp_code: Option<&str>,
    saved_host: Option<&StoredHost>,
    store: &Arc<DataStore>,
    vault: &Arc<SecretVault>,
    logger: &Arc<LogService>,
) -> CoreResult<()> {
    match auth_type {
        AuthType::Key => {
            let key_id = resolve_effective_key_id(req_key_id, saved_host)
                .ok_or_else(|| CoreError::AuthFailed("KEY_REQUIRED".into()))?;
            let stored_key = store
                .get_key(key_id)
                .ok_or_else(|| CoreError::AuthFailed("KEY_REQUIRED".into()))?;

            // Offload key decryption / KDF to blocking thread pool.
            let vault_cl = Arc::clone(vault);
            let private_key =
                tokio::task::spawn_blocking(move || KeyManager::unlock(&stored_key, &vault_cl))
                    .await
                    .map_err(|e| CoreError::Key(format!("key unlock task failed: {e}")))??;

            let auth_res = authenticate_pubkey_with_rsa_hash(handle, username, private_key).await?;
            match auth_res {
                AuthResult::Success => {}
                AuthResult::Failure {
                    partial_success: true,
                    remaining_methods,
                } => {
                    // Server requires multi-factor auth (e.g. `publickey,keyboard-interactive` or `publickey,password`).
                    complete_mfa_second_factor(
                        handle,
                        username,
                        &remaining_methods,
                        req_password,
                        req_otp_code,
                        saved_host,
                        vault,
                    )
                    .await?;
                }
                AuthResult::Failure { .. } => {
                    logger.error(
                        LogCategory::Ssh,
                        Some(session_id.to_string()),
                        format!("Public key auth rejected for {username}@{hostname}"),
                        None,
                    );
                    return Err(CoreError::AuthFailed("KEY_REJECTED".into()));
                }
            }
        }
        AuthType::LocalSsh => {
            let explicit_path = resolve_effective_identity_file(req_identity_file, saved_host);

            let candidates = tokio::task::spawn_blocking(move || {
                KeyManager::resolve_local_identity_paths(explicit_path.as_deref())
            })
            .await
            .map_err(|e| CoreError::Key(format!("local key lookup failed: {e}")))?;

            if candidates.is_empty() {
                return Err(CoreError::AuthFailed("NO_LOCAL_KEY".into()));
            }

            let passphrase = req_key_passphrase
                .filter(|p| !p.is_empty())
                .map(|p| Zeroizing::new(p.to_string()));
            let mut authed = false;
            let mut encrypted_path: Option<String> = None;
            let mut invalid_key_err: Option<String> = None;

            for path in candidates {
                let path_cl = path.clone();
                let pass_cl = passphrase.clone();
                let decoded_res: CoreResult<Result<PrivateKey, (bool, String)>> =
                    tokio::task::spawn_blocking(move || {
                        let pem = KeyManager::read_key_file_bounded(&path_cl)?;
                        match russh::keys::decode_secret_key(
                            pem.as_str(),
                            pass_cl.as_deref().map(String::as_str),
                        ) {
                            Ok(k) => Ok(Ok(k)),
                            Err(err) => {
                                let encrypted = is_likely_encrypted_key(pem.as_str());
                                Ok(Err((encrypted, err.to_string())))
                            }
                        }
                    })
                    .await
                    .map_err(|e| CoreError::Key(format!("local key decode task failed: {e}")))?;

                let private_key = match decoded_res {
                    Ok(Ok(k)) => k,
                    Ok(Err((true, _))) => {
                        if encrypted_path.is_none() {
                            encrypted_path = Some(path.to_string_lossy().into_owned());
                        }
                        continue;
                    }
                    Ok(Err((false, reason))) => {
                        if invalid_key_err.is_none() {
                            invalid_key_err =
                                Some(format!("Unreadable key '{}': {reason}", path.display()));
                        }
                        continue;
                    }
                    Err(e) => {
                        if invalid_key_err.is_none() {
                            invalid_key_err = Some(e.to_string());
                        }
                        continue;
                    }
                };

                match authenticate_pubkey_with_rsa_hash(handle, username, private_key).await {
                    Ok(AuthResult::Success) => {
                        authed = true;
                        break;
                    }
                    Ok(AuthResult::Failure {
                        partial_success: true,
                        remaining_methods,
                    }) => {
                        complete_mfa_second_factor(
                            handle,
                            username,
                            &remaining_methods,
                            req_password,
                            req_otp_code,
                            saved_host,
                            vault,
                        )
                        .await?;
                        authed = true;
                        break;
                    }
                    _ => {}
                }
            }

            if !authed {
                if let Some(enc_path) = encrypted_path {
                    return Err(CoreError::AuthFailed(format!(
                        "PASSPHRASE_REQUIRED:{enc_path}"
                    )));
                }
                if let Some(err_msg) = invalid_key_err {
                    return Err(CoreError::Key(err_msg));
                }
                logger.error(
                    LogCategory::Ssh,
                    Some(session_id.to_string()),
                    format!("Local ~/.ssh key auth rejected for {username}@{hostname}"),
                    None,
                );
                return Err(CoreError::AuthFailed("LOCAL_KEY_REJECTED".into()));
            }
        }
        AuthType::Password => {
            let password: Zeroizing<String> = match req_password {
                Some(p) if !p.is_empty() => Zeroizing::new(p.to_string()),
                _ => {
                    let enc = saved_host
                        .and_then(|h| h.encrypted_password.as_deref())
                        .ok_or_else(|| CoreError::AuthFailed("PASSWORD_REQUIRED".into()))?;
                    vault.decrypt_zeroizing(enc)?
                }
            };

            let auth_res = tokio::time::timeout(
                AUTH_TIMEOUT,
                handle.authenticate_password(username.to_string(), password.as_str().to_string()),
            )
            .await
            .map_err(|_| CoreError::Timeout("Password authentication timed out".into()))?
            .map_err(|e| CoreError::AuthFailed(e.to_string()))?;

            match auth_res {
                AuthResult::Success => {}
                AuthResult::Failure {
                    partial_success: true,
                    remaining_methods,
                } => {
                    // First factor (password) succeeded; complete second factor via keyboard-interactive
                    // without re-sending the password into 2FA prompts.
                    let ok = if remaining_methods.contains(&MethodKind::KeyboardInteractive) {
                        run_keyboard_interactive(handle, username, None, req_otp_code).await?
                    } else {
                        false
                    };
                    if !ok {
                        logger.error(
                            LogCategory::Ssh,
                            Some(session_id.to_string()),
                            format!("Second-factor auth failed for {username}@{hostname}"),
                            None,
                        );
                        return Err(CoreError::AuthFailed("PASSWORD_REJECTED".into()));
                    }
                }
                AuthResult::Failure {
                    partial_success: false,
                    remaining_methods,
                } => {
                    // Only fall back to keyboard-interactive when the server does not advertise
                    // `password` auth (e.g. `PasswordAuthentication no` + PAM keyboard-interactive).
                    // Avoids doubling Fail2ban counts and false OTP prompts on wrong passwords.
                    let allow_ki_fallback = !remaining_methods.contains(&MethodKind::Password)
                        && remaining_methods.contains(&MethodKind::KeyboardInteractive);
                    let ok = if allow_ki_fallback {
                        run_keyboard_interactive(
                            handle,
                            username,
                            Some(password.as_str()),
                            req_otp_code,
                        )
                        .await?
                    } else {
                        false
                    };
                    if !ok {
                        logger.error(
                            LogCategory::Ssh,
                            Some(session_id.to_string()),
                            format!("Password authentication failed for {username}@{hostname}"),
                            None,
                        );
                        return Err(CoreError::AuthFailed("PASSWORD_REJECTED".into()));
                    }
                }
            }
        }
    }

    Ok(())
}

/// Completes the second factor after a public-key `partial_success` (`publickey,keyboard-interactive` or `publickey,password`).
async fn complete_mfa_second_factor(
    handle: &mut Handle<AetherSshHandler>,
    username: &str,
    remaining_methods: &russh::MethodSet,
    req_password: Option<&str>,
    req_otp_code: Option<&str>,
    saved_host: Option<&StoredHost>,
    vault: &Arc<SecretVault>,
) -> CoreResult<()> {
    if remaining_methods.contains(&MethodKind::KeyboardInteractive) {
        let ok = run_keyboard_interactive(handle, username, req_password, req_otp_code).await?;
        if ok {
            return Ok(());
        }
        return Err(CoreError::AuthFailed("KEY_REJECTED".into()));
    }

    if remaining_methods.contains(&MethodKind::Password) {
        let password: Zeroizing<String> = match req_password {
            Some(p) if !p.is_empty() => Zeroizing::new(p.to_string()),
            _ => {
                let enc = saved_host
                    .and_then(|h| h.encrypted_password.as_deref())
                    .ok_or_else(|| CoreError::AuthFailed("PASSWORD_REQUIRED".into()))?;
                vault.decrypt_zeroizing(enc)?
            }
        };
        let res = tokio::time::timeout(
            AUTH_TIMEOUT,
            handle.authenticate_password(username.to_string(), password.as_str().to_string()),
        )
        .await
        .map_err(|_| CoreError::Timeout("Second-factor password auth timed out".into()))?
        .map_err(|e| CoreError::AuthFailed(e.to_string()))?;
        if matches!(res, AuthResult::Success) {
            return Ok(());
        }
        return Err(CoreError::AuthFailed("PASSWORD_REJECTED".into()));
    }

    Err(CoreError::AuthFailed("KEY_REJECTED".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pinned_rsa_host_key_prefers_sha2_before_legacy_sha1() {
        let cfg = build_ssh_config(30, &["ssh-rsa".to_string()]);
        let keys = cfg.preferred.key.as_ref();
        assert_eq!(
            keys[0],
            Algorithm::Rsa {
                hash: Some(HashAlg::Sha512)
            }
        );
        assert_eq!(
            keys[1],
            Algorithm::Rsa {
                hash: Some(HashAlg::Sha256)
            }
        );
        assert_eq!(keys[2], Algorithm::Rsa { hash: None });
    }

    #[test]
    fn explicit_empty_auth_override_does_not_fall_back_to_saved_host() {
        let saved = StoredHost {
            id: "h1".into(),
            name: "demo".into(),
            hostname: "example.com".into(),
            port: 22,
            username: "root".into(),
            auth_type: AuthType::LocalSsh,
            encrypted_password: None,
            key_id: Some("old-key".into()),
            identity_file: Some("/old/id_rsa".into()),
            proxy: ProxyConfig::default(),
            group: "General".into(),
            tags: vec![],
            color: "#6c72ff".into(),
            keepalive_secs: 30,
            notes: String::new(),
            detected_os: None,
            last_connected_at: None,
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
        };

        assert_eq!(resolve_effective_key_id(None, Some(&saved)), Some("old-key"));
        assert_eq!(resolve_effective_key_id(Some(""), Some(&saved)), None);
        assert_eq!(
            resolve_effective_key_id(Some("new-key"), Some(&saved)),
            Some("new-key")
        );

        assert_eq!(
            resolve_effective_identity_file(None, Some(&saved)).as_deref(),
            Some("/old/id_rsa")
        );
        assert_eq!(resolve_effective_identity_file(Some(""), Some(&saved)), None);
        assert_eq!(
            resolve_effective_identity_file(Some("/new/id_ed25519"), Some(&saved)).as_deref(),
            Some("/new/id_ed25519")
        );
    }
}
