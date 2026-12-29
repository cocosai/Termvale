use crate::error::{CoreError, CoreResult};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use zeroize::Zeroizing;

/// Strips IPv6 brackets and whitespace from a host literal for TCP dial/bind tuples.
pub fn strip_host_brackets(host: &str) -> &str {
    host.trim().trim_start_matches('[').trim_end_matches(']')
}

/// Validates that a host token contains no control characters or whitespace (prevents HTTP header injection).
fn validate_clean_host(host: &str) -> CoreResult<String> {
    let clean = strip_host_brackets(host);
    if clean.is_empty()
        || clean
            .bytes()
            .any(|b| b <= 0x20 || b == 0x7f || b == b'\r' || b == b'\n')
    {
        return Err(CoreError::InvalidInput("Invalid hostname".into()));
    }
    Ok(clean.to_string())
}

/// Formats a normalized lowercase host + port safely for Known Hosts keys, display, and HTTP CONNECT
/// (wrapping raw IPv6 literals in `[...]`).
pub fn format_host_port(host: &str, port: u16) -> String {
    let trimmed = strip_host_brackets(host).to_ascii_lowercase();
    if trimmed.contains(':') {
        format!("[{trimmed}]:{port}")
    } else {
        format!("{trimmed}:{port}")
    }
}

/// Dials a direct TCP stream (IPv4 & IPv6 safe via tuple resolution) with TCP_NODELAY enabled.
pub async fn connect_tcp_direct(host: &str, port: u16) -> CoreResult<TcpStream> {
    let clean = validate_clean_host(host)?;
    let stream = TcpStream::connect((clean.as_str(), port))
        .await
        .map_err(|e| {
            CoreError::Ssh(format!(
                "TCP connect failed ({}): {e}",
                format_host_port(&clean, port)
            ))
        })?;
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

/// Dials `target_host:target_port` through an HTTP CONNECT proxy (with optional Basic auth).
pub async fn connect_via_http_proxy(
    proxy_host: &str,
    proxy_port: u16,
    proxy_user: Option<&str>,
    proxy_pass: Option<&str>,
    target_host: &str,
    target_port: u16,
) -> CoreResult<TcpStream> {
    let clean_target = validate_clean_host(target_host)?;
    let mut stream = connect_tcp_direct(proxy_host, proxy_port).await?;
    let authority = format_host_port(&clean_target, target_port);

    let mut req = Zeroizing::new(format!(
        "CONNECT {authority} HTTP/1.1\r\nHost: {authority}\r\n"
    ));
    if let Some(user) = proxy_user.filter(|u| !u.is_empty()) {
        let cred = Zeroizing::new(format!("{user}:{}", proxy_pass.unwrap_or("")));
        let encoded = Zeroizing::new(B64.encode(cred.as_bytes()));
        req.push_str("Proxy-Authorization: Basic ");
        req.push_str(&encoded);
        req.push_str("\r\n");
    }
    req.push_str("Proxy-Connection: Keep-Alive\r\n\r\n");

    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| CoreError::Ssh(format!("HTTP proxy write failed: {e}")))?;
    drop(req);

    let mut buf = Vec::with_capacity(512);
    let mut byte = [0u8; 1];
    while buf.len() < 8192 {
        let n = stream
            .read(&mut byte)
            .await
            .map_err(|e| CoreError::Ssh(format!("HTTP proxy read failed: {e}")))?;
        if n == 0 {
            return Err(CoreError::Ssh(
                "HTTP proxy closed connection unexpectedly".into(),
            ));
        }
        buf.push(byte[0]);
        if buf.ends_with(b"\r\n\r\n") {
            break;
        }
    }

    if !buf.ends_with(b"\r\n\r\n") {
        return Err(CoreError::Ssh(
            "HTTP proxy response headers exceeded 8 KB limit".into(),
        ));
    }

    let header = String::from_utf8_lossy(&buf);
    let status_line = header.lines().next().unwrap_or("").trim();
    let mut parts = status_line.split_whitespace();
    let proto_ok = parts
        .next()
        .map(|p| p.starts_with("HTTP/"))
        .unwrap_or(false);
    let code_ok = parts
        .next()
        .and_then(|c| c.parse::<u16>().ok())
        .map(|code| (200..300).contains(&code))
        .unwrap_or(false);

    if !proto_ok || !code_ok {
        return Err(CoreError::Ssh(format!(
            "HTTP proxy CONNECT rejected: {status_line}"
        )));
    }
    Ok(stream)
}

/// Dials `target_host:target_port` through a SOCKS5 proxy (RFC 1928 + optional RFC 1929 user/pass).
pub async fn connect_via_socks5_proxy(
    proxy_host: &str,
    proxy_port: u16,
    proxy_user: Option<&str>,
    proxy_pass: Option<&str>,
    target_host: &str,
    target_port: u16,
) -> CoreResult<TcpStream> {
    let clean = validate_clean_host(target_host)?;
    let mut stream = connect_tcp_direct(proxy_host, proxy_port).await?;
    let has_auth = proxy_user.map(|u| !u.is_empty()).unwrap_or(false);

    let greeting: &[u8] = if has_auth {
        &[0x05, 0x02, 0x00, 0x02]
    } else {
        &[0x05, 0x01, 0x00]
    };
    stream
        .write_all(greeting)
        .await
        .map_err(|e| CoreError::Ssh(format!("SOCKS5 greeting failed: {e}")))?;

    let mut method_resp = [0u8; 2];
    stream
        .read_exact(&mut method_resp)
        .await
        .map_err(|e| CoreError::Ssh(format!("SOCKS5 handshake failed: {e}")))?;
    if method_resp[0] != 0x05 {
        return Err(CoreError::Ssh("Invalid SOCKS5 proxy response".into()));
    }

    match method_resp[1] {
        0x00 => {}
        0x02 if has_auth => {
            let user = proxy_user.unwrap_or("").as_bytes();
            let pass = proxy_pass.unwrap_or("").as_bytes();
            if user.len() > 255 || pass.len() > 255 {
                return Err(CoreError::InvalidInput(
                    "SOCKS5 credentials too long".into(),
                ));
            }
            let mut auth = Zeroizing::new(Vec::with_capacity(3 + user.len() + pass.len()));
            auth.push(0x01);
            auth.push(user.len() as u8);
            auth.extend_from_slice(user);
            auth.push(pass.len() as u8);
            auth.extend_from_slice(pass);
            stream
                .write_all(&auth)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 auth write failed: {e}")))?;
            drop(auth);

            let mut auth_resp = [0u8; 2];
            stream
                .read_exact(&mut auth_resp)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 auth read failed: {e}")))?;
            if auth_resp[0] != 0x01 || auth_resp[1] != 0x00 {
                return Err(CoreError::AuthFailed(
                    "SOCKS5 proxy authentication rejected".into(),
                ));
            }
        }
        0x02 => {
            return Err(CoreError::AuthFailed(
                "SOCKS5 proxy required username/password authentication".into(),
            ));
        }
        0xFF => {
            return Err(CoreError::AuthFailed(
                "SOCKS5 proxy has no acceptable authentication method".into(),
            ));
        }
        other => {
            return Err(CoreError::Ssh(format!(
                "Unsupported SOCKS5 auth method: 0x{other:02x}"
            )));
        }
    }

    // Send CONNECT request.
    let mut req = Vec::with_capacity(6 + clean.len());
    req.extend_from_slice(&[0x05, 0x01, 0x00]);
    if let Ok(ip) = clean.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => {
                req.push(0x01);
                req.extend_from_slice(&v4.octets());
            }
            IpAddr::V6(v6) => {
                req.push(0x04);
                req.extend_from_slice(&v6.octets());
            }
        }
    } else {
        let domain = clean.as_bytes();
        if domain.len() > 255 {
            return Err(CoreError::InvalidInput(
                "Target hostname too long for SOCKS5".into(),
            ));
        }
        req.push(0x03);
        req.push(domain.len() as u8);
        req.extend_from_slice(domain);
    }
    req.extend_from_slice(&target_port.to_be_bytes());
    stream
        .write_all(&req)
        .await
        .map_err(|e| CoreError::Ssh(format!("SOCKS5 CONNECT write failed: {e}")))?;

    let mut head = [0u8; 4];
    stream
        .read_exact(&mut head)
        .await
        .map_err(|e| CoreError::Ssh(format!("SOCKS5 CONNECT read failed: {e}")))?;
    if head[0] != 0x05 || head[1] != 0x00 {
        return Err(CoreError::Ssh(format!(
            "SOCKS5 CONNECT failed with reply code 0x{:02x}",
            head[1]
        )));
    }
    // Drain bound address + port strictly (propagate EOF / unknown ATYP errors).
    match head[3] {
        0x01 => {
            let mut skip = [0u8; 6];
            stream
                .read_exact(&mut skip)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 reply truncated (IPv4): {e}")))?;
        }
        0x04 => {
            let mut skip = [0u8; 18];
            stream
                .read_exact(&mut skip)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 reply truncated (IPv6): {e}")))?;
        }
        0x03 => {
            let mut len = [0u8; 1];
            stream
                .read_exact(&mut len)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 reply truncated (domain len): {e}")))?;
            let mut skip = vec![0u8; len[0] as usize + 2];
            stream
                .read_exact(&mut skip)
                .await
                .map_err(|e| CoreError::Ssh(format!("SOCKS5 reply truncated (domain): {e}")))?;
        }
        other => {
            return Err(CoreError::Ssh(format!(
                "Invalid SOCKS5 reply address type: 0x{other:02x}"
            )));
        }
    }

    Ok(stream)
}

/// Parses a SOCKS5 destination address from an incoming client stream (used by `-D` dynamic proxy).
pub async fn read_socks5_target(stream: &mut TcpStream) -> CoreResult<(String, u16)> {
    let mut ver_n = [0u8; 2];
    stream
        .read_exact(&mut ver_n)
        .await
        .map_err(|e| CoreError::Ssh(format!("SOCKS5 client greeting failed: {e}")))?;
    if ver_n[0] != 0x05 {
        return Err(CoreError::Ssh("Expected SOCKS5 client".into()));
    }
    let mut methods = vec![0u8; ver_n[1] as usize];
    stream.read_exact(&mut methods).await?;
    if !methods.contains(&0x00) {
        let _ = stream.write_all(&[0x05, 0xFF]).await;
        return Err(CoreError::Ssh(
            "SOCKS5 client does not support No-Auth (0x00)".into(),
        ));
    }
    // Respond with No-Auth (0x00)
    stream.write_all(&[0x05, 0x00]).await?;

    let mut hdr = [0u8; 4];
    stream.read_exact(&mut hdr).await?;
    if hdr[0] != 0x05 || hdr[1] != 0x01 {
        let _ = stream
            .write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
            .await;
        return Err(CoreError::Ssh(
            "Only SOCKS5 CONNECT command is supported".into(),
        ));
    }

    let host = match hdr[3] {
        0x01 => {
            let mut ip = [0u8; 4];
            stream.read_exact(&mut ip).await?;
            Ipv4Addr::from(ip).to_string()
        }
        0x04 => {
            let mut ip = [0u8; 16];
            stream.read_exact(&mut ip).await?;
            Ipv6Addr::from(ip).to_string()
        }
        0x03 => {
            let mut len = [0u8; 1];
            stream.read_exact(&mut len).await?;
            if len[0] == 0 {
                let _ = stream
                    .write_all(&[0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                    .await;
                return Err(CoreError::Ssh("Empty SOCKS5 target domain".into()));
            }
            let mut domain = vec![0u8; len[0] as usize];
            stream.read_exact(&mut domain).await?;
            String::from_utf8_lossy(&domain).into_owned()
        }
        _ => {
            let _ = stream
                .write_all(&[0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await;
            return Err(CoreError::Ssh("Unsupported SOCKS5 address type".into()));
        }
    };

    let mut port_bytes = [0u8; 2];
    stream.read_exact(&mut port_bytes).await?;
    let port = u16::from_be_bytes(port_bytes);
    if port == 0 {
        let _ = stream
            .write_all(&[0x05, 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
            .await;
        return Err(CoreError::Ssh("Invalid SOCKS5 target port 0".into()));
    }

    Ok((host, port))
}
