use crate::models::{AuthType, ImportHostCandidate, ProxyConfig, StoredHost};
use chrono::Utc;
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct ParsedSshConfigEntry {
    pub alias: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub identity_file: Option<String>,
    pub proxy_jump: Option<String>,
}

/// Splits an OpenSSH config directive line supporting both whitespace and `Key=Value` syntax.
fn split_directive(line: &str) -> Option<(String, String)> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    // Strip inline comments outside quotes.
    let mut in_quote = false;
    let mut quote_char = '"';
    let mut clean = String::with_capacity(trimmed.len());
    for ch in trimmed.chars() {
        if !in_quote && (ch == '"' || ch == '\'') {
            in_quote = true;
            quote_char = ch;
            clean.push(ch);
        } else if in_quote && ch == quote_char {
            in_quote = false;
            clean.push(ch);
        } else if !in_quote && ch == '#' {
            break;
        } else {
            clean.push(ch);
        }
    }
    let clean = clean.trim();
    if clean.is_empty() {
        return None;
    }

    let mut idx = None;
    for (i, ch) in clean.char_indices() {
        if ch.is_whitespace() || ch == '=' {
            idx = Some(i);
            break;
        }
    }
    let split_at = idx?;
    let key = clean[..split_at].trim().to_ascii_lowercase();
    let rest = clean[split_at..].trim_start_matches(|c: char| c.is_whitespace() || c == '=');
    let val = rest.trim();
    if key.is_empty() || val.is_empty() {
        return None;
    }
    Some((key, val.to_string()))
}

fn unquote_path(raw: &str) -> String {
    let trimmed = raw.trim();
    let inner = if (trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2)
        || (trimmed.starts_with('\'') && trimmed.ends_with('\'') && trimmed.len() >= 2)
    {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    };
    crate::keys::expand_tilde(inner)
        .to_string_lossy()
        .into_owned()
}

#[derive(Default, Clone)]
struct BlockState {
    aliases: Vec<String>,
    is_wildcard: bool,
    hostname: Option<String>,
    user: Option<String>,
    port: Option<u16>,
    identity_file: Option<String>,
    proxy_jump: Option<String>,
}

/// Canonical OpenSSH `~/.ssh/config` parser supporting:
/// - Multi-alias `Host a b`
/// - `Key=Value` and `Key Value` syntax
/// - Quoted paths with spaces & `~` expansion in `IdentityFile`
/// - `Host *` global fallback inheritance
/// - `ProxyJump` preservation
pub fn parse_openssh_entries(raw: &str) -> Vec<ParsedSshConfigEntry> {
    let mut blocks: Vec<BlockState> = Vec::new();
    let mut current: Option<BlockState> = None;
    let mut global_defaults = BlockState::default();

    let commit_block =
        |blk: BlockState, blocks: &mut Vec<BlockState>, defaults: &mut BlockState| {
            if blk.is_wildcard {
                if defaults.user.is_none() {
                    defaults.user = blk.user;
                }
                if defaults.port.is_none() {
                    defaults.port = blk.port;
                }
                if defaults.identity_file.is_none() {
                    defaults.identity_file = blk.identity_file;
                }
                if defaults.proxy_jump.is_none() {
                    defaults.proxy_jump = blk.proxy_jump;
                }
            } else if !blk.aliases.is_empty() {
                blocks.push(blk);
            }
        };

    for line in raw.lines() {
        let Some((key, val)) = split_directive(line) else {
            continue;
        };

        match key.as_str() {
            "host" => {
                if let Some(prev) = current.take() {
                    commit_block(prev, &mut blocks, &mut global_defaults);
                }
                let mut aliases = Vec::new();
                let mut is_wildcard = false;
                for token in val.split_whitespace() {
                    if token == "*" {
                        is_wildcard = true;
                    } else if !token.contains('*')
                        && !token.contains('?')
                        && !token.starts_with('!')
                    {
                        aliases.push(token.to_string());
                    }
                }
                current = Some(BlockState {
                    aliases,
                    is_wildcard: is_wildcard && val.trim() == "*",
                    ..Default::default()
                });
            }
            "match" => {
                // Skip `Match` blocks cleanly.
                if let Some(prev) = current.take() {
                    commit_block(prev, &mut blocks, &mut global_defaults);
                }
                current = Some(BlockState::default());
            }
            "hostname" => {
                if let Some(ref mut blk) = current
                    && blk.hostname.is_none()
                {
                    let cleaned = val.trim().trim_matches(['"', '\'']);
                    let token = cleaned.split_whitespace().next().unwrap_or(cleaned);
                    if !token.is_empty() {
                        blk.hostname = Some(token.to_string());
                    }
                }
            }
            "user" => {
                if let Some(ref mut blk) = current
                    && blk.user.is_none()
                {
                    let cleaned = val.trim().trim_matches(['"', '\'']);
                    let token = cleaned.split_whitespace().next().unwrap_or(cleaned);
                    if !token.is_empty() {
                        blk.user = Some(token.to_string());
                    }
                }
            }
            "port" => {
                if let Some(ref mut blk) = current
                    && blk.port.is_none()
                    && let Ok(p) = val.trim().parse::<u16>()
                    && p > 0
                {
                    blk.port = Some(p);
                }
            }
            "identityfile" => {
                if let Some(ref mut blk) = current
                    && blk.identity_file.is_none()
                {
                    blk.identity_file = Some(unquote_path(&val));
                }
            }
            "proxyjump" => {
                if let Some(ref mut blk) = current
                    && blk.proxy_jump.is_none()
                    && !val.eq_ignore_ascii_case("none")
                {
                    blk.proxy_jump = Some(val.trim().to_string());
                }
            }
            _ => {}
        }
    }

    if let Some(prev) = current.take() {
        commit_block(prev, &mut blocks, &mut global_defaults);
    }

    let mut out = Vec::new();
    for blk in blocks {
        for alias in blk.aliases {
            let hostname = blk.hostname.clone().unwrap_or_else(|| alias.clone());
            let port = blk.port.or(global_defaults.port).unwrap_or(22);
            let username = blk
                .user
                .clone()
                .or_else(|| global_defaults.user.clone())
                .unwrap_or_default();
            let identity_file = blk
                .identity_file
                .clone()
                .or_else(|| global_defaults.identity_file.clone());
            let proxy_jump = blk
                .proxy_jump
                .clone()
                .or_else(|| global_defaults.proxy_jump.clone());

            out.push(ParsedSshConfigEntry {
                alias,
                hostname,
                port,
                username,
                identity_file,
                proxy_jump,
            });
        }
    }

    out
}

/// Extracts unique `IdentityFile` paths referenced anywhere in `~/.ssh/config`
/// (including `Host *` global wildcard blocks).
pub fn extract_identity_files(raw: &str) -> Vec<String> {
    let mut seen = HashMap::new();
    let mut out = Vec::new();
    for entry in parse_openssh_entries(raw) {
        if let Some(path) = entry.identity_file
            && !path.is_empty()
            && seen.insert(path.clone(), ()).is_none()
        {
            out.push(path);
        }
    }
    // Also capture standalone `IdentityFile` directives inside `Host *` or top-level blocks
    // even when no concrete `Host` entries exist.
    for raw_line in raw.lines() {
        if let Some((k, v)) = split_directive(raw_line)
            && k == "identityfile"
        {
            let path = unquote_path(&v);
            if !path.is_empty() && seen.insert(path.clone(), ()).is_none() {
                out.push(path);
            }
        }
    }
    out
}

/// Converts OpenSSH config into `StoredHost` records (resolving default keepalive).
pub fn parse_openssh_to_stored_hosts(raw: &str, default_keepalive_secs: u64) -> Vec<StoredHost> {
    let now = Utc::now().to_rfc3339();
    parse_openssh_entries(raw)
        .into_iter()
        .map(|e| {
            let notes = if let Some(ref pj) = e.proxy_jump {
                format!("Imported from ~/.ssh/config (ProxyJump: {pj})")
            } else {
                "Imported from ~/.ssh/config".to_string()
            };
            StoredHost {
                id: Uuid::new_v4().to_string(),
                name: e.alias,
                hostname: e.hostname,
                port: e.port,
                username: e.username,
                auth_type: AuthType::LocalSsh,
                encrypted_password: None,
                key_id: None,
                identity_file: e.identity_file,
                proxy: ProxyConfig::default(),
                group: "Imported".to_string(),
                tags: vec!["ssh-config".to_string()],
                color: "#6c72ff".to_string(),
                keepalive_secs: default_keepalive_secs,
                notes,
                detected_os: None,
                last_connected_at: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            }
        })
        .collect()
}

/// Converts OpenSSH config into `ImportHostCandidate` records for interactive preview.
pub fn parse_openssh_to_candidates(raw: &str) -> Vec<ImportHostCandidate> {
    parse_openssh_entries(raw)
        .into_iter()
        .map(|e| {
            let notes = if let Some(ref pj) = e.proxy_jump {
                format!("ProxyJump: {pj}")
            } else {
                String::new()
            };
            ImportHostCandidate {
                name: e.alias,
                hostname: e.hostname,
                port: e.port,
                username: e.username,
                auth_type: AuthType::LocalSsh,
                password: None,
                has_password: false,
                identity_file: e.identity_file,
                group: "OpenSSH".to_string(),
                tags: vec!["ssh-config".to_string()],
                notes,
                source: "openssh".to_string(),
                already_exists: false,
            }
        })
        .collect()
}
