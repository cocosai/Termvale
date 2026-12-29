use crate::error::CoreResult;
use crate::models::{AuthType, ImportHostCandidate, ImportPreviewResult, StoredHost};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_IMPORT_FILE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_FOLDER_DEPTH: usize = 32;

/// Reads text files transparently supporting UTF-16 LE/BE BOM (used by `.xsh` and `.reg`)
/// as well as UTF-8 with or without BOM, bounded to 20 MB to prevent OOM.
pub fn read_text_auto_encoding(path: &Path) -> CoreResult<String> {
    let meta = fs::metadata(path)?;
    if meta.len() > MAX_IMPORT_FILE_BYTES {
        return Err(crate::error::CoreError::InvalidInput(format!(
            "File '{}' exceeds 20 MB import limit",
            path.display()
        )));
    }
    let bytes = fs::read(path)?;
    Ok(decode_text_bytes(&bytes))
}

fn decode_text_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.len() >= 8 && bytes[1] == 0 && bytes[3] == 0 && bytes[5] == 0 {
        let u16s: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// Parses one or more user-selected files or directories into import preview candidates.
pub fn preview_from_paths(
    source_hint: &str,
    paths: &[PathBuf],
    existing: &[StoredHost],
) -> CoreResult<ImportPreviewResult> {
    let mut candidates = Vec::new();
    let mut warnings = Vec::new();
    let effective_source = source_hint.trim().to_ascii_lowercase();

    for path in paths {
        if !path.exists() {
            warnings.push(format!("Path not found: {}", path.display()));
            continue;
        }
        if path.is_dir() {
            parse_directory(&effective_source, path, &mut candidates, &mut warnings)?;
        } else {
            parse_single_file(
                &effective_source,
                path,
                None,
                None,
                &mut candidates,
                &mut warnings,
            )?;
        }
    }

    dedup_and_mark_existing(&mut candidates, existing);

    Ok(ImportPreviewResult {
        batch_id: String::new(),
        source_id: if effective_source.is_empty() {
            "auto".to_string()
        } else {
            effective_source
        },
        candidates,
        warnings,
    })
}

/// Parses pasted text content (OpenSSH config, Termius/universal CSV, JSON, MobaXterm, Tabby YAML, PuTTY .reg).
pub fn preview_from_text(
    source_hint: &str,
    raw: &str,
    existing: &[StoredHost],
) -> CoreResult<ImportPreviewResult> {
    let mut candidates = Vec::new();
    let mut warnings = Vec::new();
    let hint = source_hint.trim().to_ascii_lowercase();
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(ImportPreviewResult {
            batch_id: String::new(),
            source_id: hint,
            candidates,
            warnings,
        });
    }

    if hint == "xshell" || trimmed.contains("[CONNECTION]") {
        if let Some(c) = parse_xshell_ini(trimmed, "Xshell", "Xshell") {
            candidates.push(c);
        }
    } else if hint == "mobaxterm" || trimmed.contains("[Bookmarks") {
        candidates.extend(parse_mobaxterm(trimmed));
    } else if hint == "putty" || trimmed.contains("PuTTY\\Sessions") {
        candidates.extend(parse_putty_reg(trimmed));
    } else if hint == "securecrt" || trimmed.contains("S:\"Hostname\"=") {
        if let Some(c) = parse_securecrt_ini(trimmed, "SecureCRT", "SecureCRT") {
            candidates.push(c);
        }
    } else if hint == "tabby" || (trimmed.contains("profiles:") && trimmed.contains("type: ssh")) {
        candidates.extend(parse_tabby_yaml(trimmed));
    } else if hint == "electerm" {
        if trimmed.starts_with('{') && trimmed.contains('\n') {
            candidates.extend(parse_electerm_nedb(trimmed));
        }
        if candidates.is_empty() {
            parse_json_content(&hint, trimmed, None, &mut candidates, &mut warnings);
        }
    } else if trimmed.starts_with('{') || trimmed.starts_with('[') {
        let mut json_warnings = Vec::new();
        parse_json_content(&hint, trimmed, None, &mut candidates, &mut json_warnings);
        if candidates.is_empty() && trimmed.starts_with('{') && trimmed.contains('\n') {
            candidates.extend(parse_electerm_nedb(trimmed));
        }
        if candidates.is_empty() {
            warnings.extend(json_warnings);
        }
    } else if hint == "openssh"
        || trimmed.lines().any(|l| {
            let low = l.trim().to_ascii_lowercase();
            low.starts_with("host ") || low.starts_with("hostname ")
        })
    {
        candidates.extend(parse_openssh_config(trimmed));
    } else if trimmed.contains(',') {
        candidates.extend(parse_csv_hosts(
            trimmed,
            if hint.is_empty() { "csv" } else { &hint },
        ));
    } else {
        candidates.extend(parse_openssh_config(trimmed));
    }

    dedup_and_mark_existing(&mut candidates, existing);

    Ok(ImportPreviewResult {
        batch_id: String::new(),
        source_id: if hint.is_empty() {
            "auto".to_string()
        } else {
            hint
        },
        candidates,
        warnings,
    })
}

fn parse_directory(
    source_hint: &str,
    root: &Path,
    out: &mut Vec<ImportHostCandidate>,
    warnings: &mut Vec<String>,
) -> CoreResult<()> {
    let folder_map = collect_finalshell_folders(root);

    let mut stack: Vec<(PathBuf, Vec<String>)> = vec![(root.to_path_buf(), Vec::new())];
    let mut visited = 0usize;

    'walk: while let Some((dir, rel_groups)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > 4000 {
                warnings.push("Directory scan capped at 4000 entries.".to_string());
                break 'walk;
            }
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().into_owned();
            if ft.is_dir() {
                let mut next_groups = rel_groups.clone();
                if !file_name.starts_with('.') {
                    next_groups.push(file_name);
                }
                stack.push((path, next_groups));
                continue;
            }

            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let fname_low = file_name.to_ascii_lowercase();

            let group_from_dir = if rel_groups.is_empty() {
                None
            } else {
                Some(rel_groups.join("/"))
            };

            if ext == "xsh" {
                if let Ok(text) = read_text_auto_encoding(&path) {
                    let stem = path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("Xshell Host");
                    let grp = group_from_dir.as_deref().unwrap_or("Xshell");
                    if let Some(c) = parse_xshell_ini(&text, stem, grp) {
                        out.push(c);
                    }
                }
            } else if source_hint == "securecrt" && ext == "ini" {
                if let Ok(text) = read_text_auto_encoding(&path) {
                    let stem = path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("SecureCRT");
                    let grp = group_from_dir.as_deref().unwrap_or("SecureCRT");
                    if let Some(c) = parse_securecrt_ini(&text, stem, grp) {
                        out.push(c);
                    }
                }
            } else if fname_low.ends_with("_connect_config.json")
                || (source_hint == "finalshell" && ext == "json" && !fname_low.contains("folder"))
            {
                if let Ok(text) = read_text_auto_encoding(&path)
                    && let Some(c) =
                        parse_finalshell_json(&text, &folder_map, group_from_dir.as_deref(), true)
                {
                    out.push(c);
                }
            } else if matches!(
                ext.as_str(),
                "mxtsessions" | "csv" | "reg" | "sessions" | "nedb" | "config"
            ) || fname_low == "config"
                || (source_hint != "xshell"
                    && source_hint != "finalshell"
                    && matches!(ext.as_str(), "json" | "yaml" | "yml" | "ini"))
            {
                let _ = parse_single_file(
                    source_hint,
                    &path,
                    group_from_dir.as_deref(),
                    Some(&folder_map),
                    out,
                    warnings,
                );
            }
        }
    }

    Ok(())
}

fn collect_finalshell_folders(root: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut stack = vec![root.to_path_buf()];
    let mut scanned = 0usize;

    'scan: while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            scanned += 1;
            if scanned > 2000 {
                break 'scan;
            }
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let path = entry.path();
            if ft.is_dir() {
                stack.push(path);
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if fname.ends_with(".json")
                && fname.contains("folder")
                && let Ok(raw) = read_text_auto_encoding(&path)
                && let Ok(val) = serde_json::from_str::<Value>(&raw)
            {
                extract_folder_entries(&val, &mut map, 0);
            }
        }
    }
    map
}

fn extract_folder_entries(val: &Value, map: &mut HashMap<String, String>, depth: usize) {
    if depth >= MAX_FOLDER_DEPTH {
        return;
    }
    match val {
        Value::Object(obj) => {
            if let (Some(id), Some(name)) = (
                obj.get("id").and_then(|v| v.as_str()),
                obj.get("name").and_then(|v| v.as_str()),
            ) && !id.is_empty()
                && !name.is_empty()
            {
                map.insert(id.to_string(), name.to_string());
            }
            for child in obj.values() {
                if child.is_array() || child.is_object() {
                    extract_folder_entries(child, map, depth + 1);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                extract_folder_entries(item, map, depth + 1);
            }
        }
        _ => {}
    }
}

fn parse_single_file(
    source_hint: &str,
    path: &Path,
    default_group: Option<&str>,
    precomputed_folder_map: Option<&HashMap<String, String>>,
    out: &mut Vec<ImportHostCandidate>,
    warnings: &mut Vec<String>,
) -> CoreResult<()> {
    let text = read_text_auto_encoding(path)?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported");

    if ext == "nedb" || source_hint == "electerm" {
        let parsed = parse_electerm_nedb(&text);
        if !parsed.is_empty() {
            out.extend(parsed);
            return Ok(());
        }
    }

    if (ext == "xsh" || source_hint == "xshell")
        && let Some(c) = parse_xshell_ini(&text, stem, default_group.unwrap_or("Xshell"))
    {
        out.push(c);
        return Ok(());
    }

    if (source_hint == "securecrt" || text.contains("S:\"Hostname\"="))
        && let Some(c) = parse_securecrt_ini(&text, stem, default_group.unwrap_or("SecureCRT"))
    {
        out.push(c);
        return Ok(());
    }

    if ext == "mxtsessions" || source_hint == "mobaxterm" || text.contains("[Bookmarks") {
        let parsed = parse_mobaxterm(&text);
        if !parsed.is_empty() {
            out.extend(parsed);
            return Ok(());
        }
    }

    if ext == "reg" || source_hint == "putty" || text.contains("PuTTY\\Sessions") {
        let parsed = parse_putty_reg(&text);
        if !parsed.is_empty() {
            out.extend(parsed);
            return Ok(());
        }
    }

    if ext == "yaml" || ext == "yml" || source_hint == "tabby" {
        let parsed = parse_tabby_yaml(&text);
        if !parsed.is_empty() {
            out.extend(parsed);
            return Ok(());
        }
    }

    if ext == "csv" {
        out.extend(parse_csv_hosts(
            &text,
            if source_hint.is_empty() || source_hint == "auto" {
                "termius"
            } else {
                source_hint
            },
        ));
        return Ok(());
    }

    if ext == "json"
        || ext == "sessions"
        || text.trim_start().starts_with('{')
        || text.trim_start().starts_with('[')
    {
        let owned_map;
        let folder_map = match precomputed_folder_map {
            Some(m) => m,
            None => {
                owned_map = path
                    .parent()
                    .map(collect_finalshell_folders)
                    .unwrap_or_default();
                &owned_map
            }
        };
        let is_fs_file = path
            .file_name()
            .and_then(|s| s.to_str())
            .map(|s| s.ends_with("_connect_config.json"))
            .unwrap_or(false)
            || source_hint == "finalshell";
        if let Some(c) = parse_finalshell_json(&text, folder_map, default_group, is_fs_file) {
            out.push(c);
            return Ok(());
        }
        parse_json_content(source_hint, &text, default_group, out, warnings);
        return Ok(());
    }

    let parsed = parse_openssh_config(&text);
    if !parsed.is_empty() {
        out.extend(parsed);
        return Ok(());
    }

    if text.contains(',') {
        out.extend(parse_csv_hosts(&text, "csv"));
    } else {
        warnings.push(format!("No SSH hosts found in {}", path.display()));
    }

    Ok(())
}

/* =========================== 1. Xshell (.xsh) =========================== */

fn parse_xshell_ini(raw: &str, file_stem: &str, group: &str) -> Option<ImportHostCandidate> {
    let mut section = String::new();
    let mut protocol = String::new();
    let mut host = String::new();
    let mut port: u16 = 22;
    let mut username = String::new();
    let mut auth_method = String::new();
    let mut user_key = String::new();
    let mut description = String::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            section = trimmed[1..trimmed.len() - 1].to_ascii_uppercase();
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim();
        match (section.as_str(), key) {
            ("CONNECTION", "Protocol") => protocol = val.to_ascii_uppercase(),
            ("CONNECTION", "Host") => host = val.to_string(),
            ("CONNECTION", "Port") => {
                if let Ok(p) = val.parse::<u16>()
                    && p > 0
                {
                    port = p;
                }
            }
            ("CONNECTION", "Description") | ("SESSIONINFO", "Description") => {
                if !val.is_empty() && description.is_empty() {
                    description = val.to_string();
                }
            }
            ("CONNECTION:AUTHENTICATION", "UserName") => username = val.to_string(),
            ("CONNECTION:AUTHENTICATION", "Method") => auth_method = val.to_ascii_lowercase(),
            ("CONNECTION:AUTHENTICATION", "UserKey") => user_key = val.to_string(),
            _ => {}
        }
    }

    if host.is_empty() {
        return None;
    }
    if !protocol.is_empty() && protocol != "SSH" && protocol != "SFTP" {
        return None;
    }

    let is_key =
        auth_method.contains("publickey") || auth_method.contains("key") || !user_key.is_empty();
    Some(ImportHostCandidate {
        name: file_stem.to_string(),
        hostname: host,
        port,
        username,
        auth_type: if is_key {
            AuthType::LocalSsh
        } else {
            AuthType::Password
        },
        password: None,
        has_password: false,
        identity_file: if !user_key.is_empty() {
            Some(user_key)
        } else {
            None
        },
        group: if group.is_empty() {
            "Xshell".to_string()
        } else {
            group.to_string()
        },
        tags: vec!["xshell".to_string()],
        notes: description,
        source: "xshell".to_string(),
        already_exists: false,
    })
}

/* =========================== 2. FinalShell (.json) =========================== */

fn parse_finalshell_json(
    raw: &str,
    folder_map: &HashMap<String, String>,
    default_group: Option<&str>,
    relaxed: bool,
) -> Option<ImportHostCandidate> {
    let val: Value = serde_json::from_str(raw).ok()?;
    let obj = val.as_object()?;

    let has_fs_marker = relaxed
        || obj.contains_key("user_name")
        || obj.contains_key("authentication_type")
        || obj.contains_key("secret_key_id")
        || obj.contains_key("parent_id");
    if !has_fs_marker {
        return None;
    }

    if let Some(t) = obj.get("type").and_then(|v| v.as_i64())
        && t == 102
    {
        return None;
    }

    let hostname = obj
        .get("host")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    if hostname.is_empty() {
        return None;
    }

    let name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&hostname)
        .to_string();

    let port = obj
        .get("port")
        .and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        })
        .and_then(|p| u16::try_from(p).ok())
        .filter(|p| *p > 0)
        .unwrap_or(22);

    let username = obj
        .get("user_name")
        .or_else(|| obj.get("userName"))
        .or_else(|| obj.get("username"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let auth_num = obj
        .get("authentication_type")
        .and_then(|v| v.as_i64())
        .unwrap_or(1);

    let parent_id = obj.get("parent_id").and_then(|v| v.as_str()).unwrap_or("");
    let group = folder_map
        .get(parent_id)
        .cloned()
        .or_else(|| default_group.map(ToString::to_string))
        .unwrap_or_else(|| "FinalShell".to_string());

    let notes = obj
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    Some(ImportHostCandidate {
        name,
        hostname,
        port,
        username,
        auth_type: if auth_num == 2 {
            AuthType::LocalSsh
        } else {
            AuthType::Password
        },
        password: None,
        has_password: false,
        identity_file: None,
        group,
        tags: vec!["finalshell".to_string()],
        notes,
        source: "finalshell".to_string(),
        already_exists: false,
    })
}

/* =========================== 3. MobaXterm (.mxtsessions / .ini) =========================== */

fn parse_mobaxterm(raw: &str) -> Vec<ImportHostCandidate> {
    let mut results = Vec::new();
    let mut in_bookmarks = false;
    let mut current_group = "MobaXterm".to_string();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') {
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            let sec = &trimmed[1..trimmed.len() - 1];
            in_bookmarks = sec.eq_ignore_ascii_case("Bookmarks") || sec.starts_with("Bookmarks_");
            if in_bookmarks {
                current_group = "MobaXterm".to_string();
            }
            continue;
        }
        if !in_bookmarks {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim();
        if key.eq_ignore_ascii_case("SubRep") {
            let clean = val.trim_matches('\\').replace('\\', "/");
            if !clean.is_empty() {
                current_group = clean;
            }
            continue;
        }
        if key.eq_ignore_ascii_case("ImgNum") {
            continue;
        }
        let Some(pct_idx) = val.find('%') else {
            continue;
        };
        let prefix = &val[..pct_idx];
        // MobaXterm session type `#0` is SSH (other suffixes like #4/#5 are RDP/VNC/Telnet).
        if !prefix.ends_with("#0") {
            continue;
        }
        let fields: Vec<&str> = val[pct_idx + 1..].split('%').collect();
        if fields.len() < 3 {
            continue;
        }
        let hostname = fields[0].trim();
        if hostname.is_empty() {
            continue;
        }
        let port = fields[1].trim().parse::<u16>().unwrap_or(22).max(1);
        let username = fields[2].trim().to_string();
        let key_path = fields
            .get(14)
            .map(|s| s.trim())
            .filter(|s| {
                !s.is_empty()
                    && (s.contains('/')
                        || s.contains('\\')
                        || s.ends_with(".pem")
                        || s.ends_with(".ppk"))
            })
            .map(ToString::to_string);

        results.push(ImportHostCandidate {
            name: key.to_string(),
            hostname: hostname.to_string(),
            port,
            username,
            auth_type: if key_path.is_some() {
                AuthType::LocalSsh
            } else {
                AuthType::Password
            },
            password: None,
            has_password: false,
            identity_file: key_path,
            group: current_group.clone(),
            tags: vec!["mobaxterm".to_string()],
            notes: String::new(),
            source: "mobaxterm".to_string(),
            already_exists: false,
        });
    }

    results
}

/* =========================== 4. Electerm (.nedb) =========================== */

fn parse_electerm_nedb(raw: &str) -> Vec<ImportHostCandidate> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('{') {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let Some(obj) = val.as_object() else { continue };
        if let Some(t) = obj.get("type").and_then(|v| v.as_str()) {
            let tl = t.to_ascii_lowercase();
            if !tl.is_empty() && tl != "ssh" && tl != "sftp" {
                continue;
            }
        }
        let hostname = obj
            .get("host")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if hostname.is_empty() {
            continue;
        }
        let name = obj
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&hostname)
            .to_string();
        let port = obj
            .get("port")
            .and_then(|v| v.as_u64())
            .and_then(|p| u16::try_from(p).ok())
            .filter(|p| *p > 0)
            .unwrap_or(22);
        let username = obj
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let notes = obj
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        out.push(ImportHostCandidate {
            name,
            hostname,
            port,
            username,
            auth_type: AuthType::Password,
            password: None,
            has_password: false,
            identity_file: None,
            group: "Electerm".to_string(),
            tags: vec!["electerm".to_string()],
            notes,
            source: "electerm".to_string(),
            already_exists: false,
        });
    }
    out
}

/* =========================== 5. SecureCRT (.ini) =========================== */

fn parse_securecrt_ini(raw: &str, file_stem: &str, group: &str) -> Option<ImportHostCandidate> {
    let mut host = String::new();
    let mut port: u16 = 22;
    let mut user = String::new();
    let mut proto = String::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(v) = trimmed.strip_prefix("S:\"Hostname\"=") {
            host = v.trim().to_string();
        } else if let Some(v) = trimmed.strip_prefix("S:\"Username\"=") {
            user = v.trim().to_string();
        } else if let Some(v) = trimmed.strip_prefix("S:\"Protocol Name\"=") {
            proto = v.trim().to_ascii_lowercase();
        } else if let Some(v) = trimmed.strip_prefix("D:\"[SSH2] Port\"=")
            && let Ok(p) = u32::from_str_radix(v.trim(), 16)
            && let Ok(p16) = u16::try_from(p)
            && p16 > 0
        {
            port = p16;
        }
    }

    if host.is_empty() || (!proto.is_empty() && !proto.contains("ssh")) {
        return None;
    }

    Some(ImportHostCandidate {
        name: file_stem.to_string(),
        hostname: host,
        port,
        username: user,
        auth_type: AuthType::Password,
        password: None,
        has_password: false,
        identity_file: None,
        group: if group.is_empty() {
            "SecureCRT".to_string()
        } else {
            group.to_string()
        },
        tags: vec!["securecrt".to_string()],
        notes: String::new(),
        source: "securecrt".to_string(),
        already_exists: false,
    })
}

/* =========================== 6. Termius & Universal CSV =========================== */

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();

    while let Some(c) = chars.next() {
        match c {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    current.push('"');
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                fields.push(std::mem::take(&mut current));
            }
            _ => current.push(c),
        }
    }
    fields.push(current);
    fields
}

fn parse_csv_hosts(raw: &str, source_label: &str) -> Vec<ImportHostCandidate> {
    let mut lines = raw.lines().filter(|l| !l.trim().is_empty());
    let Some(header_line) = lines.next() else {
        return Vec::new();
    };
    let headers: Vec<String> = parse_csv_line(header_line)
        .into_iter()
        .map(|h| h.trim().to_ascii_lowercase().replace([' ', '_', '-'], ""))
        .collect();

    let find_col = |names: &[&str]| -> Option<usize> {
        headers.iter().position(|h| names.iter().any(|n| h == n))
    };

    let idx_host = find_col(&["hostname/ip", "hostname", "host", "ip", "address", "server"]);
    let Some(idx_host) = idx_host else {
        return Vec::new();
    };
    let idx_name = find_col(&["label", "name", "title", "alias"]);
    let idx_port = find_col(&["port"]);
    let idx_user = find_col(&["username", "user", "login"]);
    let idx_pass = find_col(&["password", "pass", "pwd"]);
    let idx_group = find_col(&["groups", "group", "folder", "category"]);
    let idx_tags = find_col(&["tags", "tag"]);
    let idx_proto = find_col(&["protocol", "type"]);
    let idx_key = find_col(&["privatekey", "identityfile", "keypath", "key"]);
    let idx_notes = find_col(&["notes", "note", "description", "comment"]);

    let mut out = Vec::new();
    for line in lines {
        let cols = parse_csv_line(line);
        let get = |idx: Option<usize>| -> String {
            idx.and_then(|i| cols.get(i))
                .map(|s| s.trim().to_string())
                .unwrap_or_default()
        };
        let get_raw = |idx: Option<usize>| -> String {
            idx.and_then(|i| cols.get(i)).cloned().unwrap_or_default()
        };

        let proto = get(idx_proto).to_ascii_lowercase();
        if !proto.is_empty() && proto != "ssh" && proto != "sftp" {
            continue;
        }

        let hostname = get(Some(idx_host));
        if hostname.is_empty() {
            continue;
        }
        let name = {
            let n = get(idx_name);
            if n.is_empty() { hostname.clone() } else { n }
        };
        let port = get(idx_port).parse::<u16>().unwrap_or(22).max(1);
        let username = get(idx_user);
        let password = {
            let p = get_raw(idx_pass);
            if p.is_empty() { None } else { Some(p) }
        };
        let identity_file = {
            let k = get(idx_key);
            if k.is_empty() { None } else { Some(k) }
        };
        let group = {
            let g = get(idx_group);
            if g.is_empty() {
                if source_label == "termius" {
                    "Termius".to_string()
                } else {
                    "Imported".to_string()
                }
            } else {
                g
            }
        };
        let tags: Vec<String> = get(idx_tags)
            .split([',', ';', ' '])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        let auth_type = if identity_file.is_some() && password.is_none() {
            AuthType::LocalSsh
        } else {
            AuthType::Password
        };

        let has_password = password.is_some();
        out.push(ImportHostCandidate {
            name,
            hostname,
            port,
            username,
            auth_type,
            password,
            has_password,
            identity_file,
            group,
            tags,
            notes: get(idx_notes),
            source: source_label.to_string(),
            already_exists: false,
        });
    }

    out
}

/* =========================== 7. JSON (Termius / WindTerm / Electerm / Generic) =========================== */

fn parse_json_content(
    source_hint: &str,
    raw: &str,
    default_group: Option<&str>,
    out: &mut Vec<ImportHostCandidate>,
    warnings: &mut Vec<String>,
) {
    let Ok(val) = serde_json::from_str::<Value>(raw) else {
        warnings.push("Failed to parse JSON content.".to_string());
        return;
    };

    let mut group_map: HashMap<String, String> = HashMap::new();
    if let Some(obj) = val.as_object() {
        for gkey in ["groups", "bookmarkGroups"] {
            if let Some(arr) = obj.get(gkey).and_then(|v| v.as_array()) {
                for g in arr {
                    if let (Some(id), Some(title)) = (
                        g.get("id").and_then(|v| v.as_str()),
                        g.get("label")
                            .or_else(|| g.get("title"))
                            .or_else(|| g.get("name"))
                            .and_then(|v| v.as_str()),
                    ) {
                        group_map.insert(id.to_string(), title.to_string());
                    }
                }
            }
        }
    }

    let items: Vec<&Value> = if let Some(arr) = val.as_array() {
        arr.iter().collect()
    } else if let Some(obj) = val.as_object() {
        if let Some(arr) = obj
            .get("hosts")
            .or_else(|| obj.get("bookmarks"))
            .or_else(|| obj.get("sessions"))
            .and_then(|v| v.as_array())
        {
            arr.iter().collect()
        } else {
            vec![&val]
        }
    } else {
        Vec::new()
    };

    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };

        if let Some(proto) = obj
            .get("session.protocol")
            .or_else(|| obj.get("protocol"))
            .and_then(|v| v.as_str())
        {
            let p_low = proto.to_ascii_lowercase();
            if !p_low.is_empty() && p_low != "ssh" && p_low != "sftp" {
                continue;
            }
        }

        let hostname = obj
            .get("hostname")
            .or_else(|| obj.get("host"))
            .or_else(|| obj.get("address"))
            .or_else(|| obj.get("session.target"))
            .or_else(|| obj.get("ip"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        if hostname.is_empty() {
            continue;
        }

        let name = obj
            .get("name")
            .or_else(|| obj.get("label"))
            .or_else(|| obj.get("title"))
            .or_else(|| obj.get("session.label"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&hostname)
            .to_string();

        let port = obj
            .get("port")
            .or_else(|| obj.get("session.port"))
            .and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
            })
            .and_then(|p| u16::try_from(p).ok())
            .filter(|p| *p > 0)
            .unwrap_or(22);

        let username = obj
            .get("username")
            .or_else(|| obj.get("user"))
            .or_else(|| obj.get("user_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        let password = obj
            .get("password")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        let identity_file = obj
            .get("identityFile")
            .or_else(|| obj.get("identity_file"))
            .or_else(|| obj.get("privateKeyPath"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        let group = obj
            .get("group")
            .or_else(|| obj.get("session.group"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .or_else(|| {
                obj.get("group_id")
                    .or_else(|| obj.get("groupId"))
                    .and_then(|v| v.as_str())
                    .and_then(|id| group_map.get(id).cloned())
            })
            .or_else(|| default_group.map(ToString::to_string))
            .unwrap_or_else(|| {
                if source_hint.is_empty() || source_hint == "auto" {
                    "Imported".to_string()
                } else {
                    source_hint.to_string()
                }
            });

        let tags: Vec<String> = obj
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|t| t.as_str().map(str::trim))
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string)
                    .collect()
            })
            .unwrap_or_default();

        let notes = obj
            .get("notes")
            .or_else(|| obj.get("description"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        let detected_src = if obj.contains_key("session.target") {
            "windterm"
        } else if !source_hint.is_empty() && source_hint != "auto" {
            source_hint
        } else {
            "json"
        };

        let has_password = password.is_some();
        out.push(ImportHostCandidate {
            name,
            hostname,
            port,
            username,
            auth_type: if identity_file.is_some() && password.is_none() {
                AuthType::LocalSsh
            } else {
                AuthType::Password
            },
            password,
            has_password,
            identity_file,
            group,
            tags,
            notes,
            source: detected_src.to_string(),
            already_exists: false,
        });
    }
}

/* =========================== 8. Tabby (config.yaml) =========================== */

fn parse_tabby_yaml(raw: &str) -> Vec<ImportHostCandidate> {
    let mut out = Vec::new();
    let mut in_profiles = false;
    let mut cur_name = String::new();
    let mut cur_type = String::new();
    let mut cur_group = String::new();
    let mut cur_host = String::new();
    let mut cur_port: u16 = 22;
    let mut cur_user = String::new();

    let flush = |out: &mut Vec<ImportHostCandidate>,
                 name: &mut String,
                 typ: &mut String,
                 grp: &mut String,
                 host: &mut String,
                 port: &mut u16,
                 user: &mut String| {
        if typ == "ssh" && !host.is_empty() {
            out.push(ImportHostCandidate {
                name: if name.is_empty() {
                    host.clone()
                } else {
                    name.clone()
                },
                hostname: host.clone(),
                port: (*port).max(1),
                username: user.clone(),
                auth_type: AuthType::Password,
                password: None,
                has_password: false,
                identity_file: None,
                group: if grp.is_empty() {
                    "Tabby".to_string()
                } else {
                    grp.clone()
                },
                tags: vec!["tabby".to_string()],
                notes: String::new(),
                source: "tabby".to_string(),
                already_exists: false,
            });
        }
        name.clear();
        typ.clear();
        grp.clear();
        host.clear();
        *port = 22;
        user.clear();
    };

    let mut profile_indent: Option<usize> = None;
    let mut skip_nested_above: Option<usize> = None;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start().len();
        if !line.starts_with(' ') && !line.starts_with('\t') {
            if trimmed == "profiles:" {
                in_profiles = true;
                profile_indent = None;
                skip_nested_above = None;
                continue;
            } else if in_profiles {
                flush(
                    &mut out,
                    &mut cur_name,
                    &mut cur_type,
                    &mut cur_group,
                    &mut cur_host,
                    &mut cur_port,
                    &mut cur_user,
                );
                in_profiles = false;
                skip_nested_above = None;
                continue;
            }
        }
        if !in_profiles {
            continue;
        }
        if let Some(skip_lvl) = skip_nested_above {
            if indent > skip_lvl {
                continue;
            }
            skip_nested_above = None;
        }
        if trimmed.starts_with("- ") {
            let expected = *profile_indent.get_or_insert(indent);
            if indent == expected {
                flush(
                    &mut out,
                    &mut cur_name,
                    &mut cur_type,
                    &mut cur_group,
                    &mut cur_host,
                    &mut cur_port,
                    &mut cur_user,
                );
            } else {
                continue;
            }
        }
        let kv = trimmed.trim_start_matches("- ").trim();
        let Some((k, v)) = kv.split_once(':') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim().trim_matches(['"', '\'']);
        if val.is_empty() {
            // Skip nested structures like `forwardedPorts:`, `scripts:`, `env:`, etc.
            if key != "options" {
                skip_nested_above = Some(indent);
            }
            continue;
        }
        match key {
            "type" => cur_type = val.to_ascii_lowercase(),
            "name" => cur_name = val.to_string(),
            "group" => cur_group = val.to_string(),
            "host" => cur_host = val.to_string(),
            "port" => {
                if let Ok(p) = val.parse::<u16>()
                    && p > 0
                {
                    cur_port = p;
                }
            }
            "user" => cur_user = val.to_string(),
            _ => {}
        }
    }

    flush(
        &mut out,
        &mut cur_name,
        &mut cur_type,
        &mut cur_group,
        &mut cur_host,
        &mut cur_port,
        &mut cur_user,
    );
    out
}

/* =========================== 9. PuTTY (.reg export) =========================== */

fn url_decode_putty_name(encoded: &str) -> String {
    let bytes = encoded.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3])
            && let Ok(v) = u8::from_str_radix(hex_str, 16)
        {
            out.push(v);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_putty_reg(raw: &str) -> Vec<ImportHostCandidate> {
    let mut out = Vec::new();
    let mut cur_name: Option<String> = None;
    let mut host = String::new();
    let mut port: u16 = 22;
    let mut user = String::new();
    let mut key_file = String::new();
    let mut proto = String::new();

    let flush = |out: &mut Vec<ImportHostCandidate>,
                 name: &mut Option<String>,
                 host: &mut String,
                 port: &mut u16,
                 user: &mut String,
                 key: &mut String,
                 proto: &mut String| {
        if let Some(session_name) = name.take()
            && !host.is_empty()
            && session_name != "Default Settings"
            && (proto.is_empty() || proto == "ssh")
        {
            let (parsed_user, parsed_host) = match host.split_once('@') {
                Some((u, h)) if user.is_empty() => (u.to_string(), h.to_string()),
                _ => (user.clone(), host.clone()),
            };
            out.push(ImportHostCandidate {
                name: session_name,
                hostname: parsed_host,
                port: (*port).max(1),
                username: parsed_user,
                auth_type: if !key.is_empty() {
                    AuthType::LocalSsh
                } else {
                    AuthType::Password
                },
                password: None,
                has_password: false,
                identity_file: if key.is_empty() {
                    None
                } else {
                    Some(key.clone())
                },
                group: "PuTTY".to_string(),
                tags: vec!["putty".to_string()],
                notes: String::new(),
                source: "putty".to_string(),
                already_exists: false,
            });
        }
        host.clear();
        *port = 22;
        user.clear();
        key.clear();
        proto.clear();
    };

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            flush(
                &mut out,
                &mut cur_name,
                &mut host,
                &mut port,
                &mut user,
                &mut key_file,
                &mut proto,
            );
            let inner = &trimmed[1..trimmed.len() - 1];
            if let Some(pos) = inner.find("PuTTY\\Sessions\\") {
                let raw_name = &inner[pos + "PuTTY\\Sessions\\".len()..];
                if !raw_name.is_empty() {
                    cur_name = Some(url_decode_putty_name(raw_name));
                }
            }
            continue;
        }
        if cur_name.is_none() {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim().trim_matches('"');
        let val = v.trim();
        match key {
            "HostName" => host = val.trim_matches('"').to_string(),
            "UserName" => user = val.trim_matches('"').to_string(),
            "Protocol" => proto = val.trim_matches('"').to_ascii_lowercase(),
            "PublicKeyFile" => key_file = val.trim_matches('"').replace("\\\\", "\\"),
            "PortNumber" => {
                if let Some(hex) = val.strip_prefix("dword:")
                    && let Ok(p) = u32::from_str_radix(hex, 16)
                    && let Ok(p16) = u16::try_from(p)
                    && p16 > 0
                {
                    port = p16;
                }
            }
            _ => {}
        }
    }

    flush(
        &mut out,
        &mut cur_name,
        &mut host,
        &mut port,
        &mut user,
        &mut key_file,
        &mut proto,
    );
    out
}

/* =========================== 10. OpenSSH (~/.ssh/config) =========================== */

pub fn parse_openssh_config(raw: &str) -> Vec<ImportHostCandidate> {
    crate::storage::openssh_config::parse_openssh_to_candidates(raw)
}

fn dedup_and_mark_existing(candidates: &mut Vec<ImportHostCandidate>, existing: &[StoredHost]) {
    let mut seen = HashSet::new();
    candidates.retain(|c| {
        let key = (
            c.name.to_ascii_lowercase(),
            c.hostname.to_ascii_lowercase(),
            c.port,
            c.username.to_ascii_lowercase(),
        );
        seen.insert(key)
    });

    for c in candidates.iter_mut() {
        c.already_exists = existing.iter().any(|e| {
            e.hostname.eq_ignore_ascii_case(&c.hostname)
                && e.port == c.port
                && e.username.eq_ignore_ascii_case(&c.username)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_popular_ssh_client_formats() {
        // 1. Xshell UTF-16 LE BOM `.xsh`
        let xsh_str = "[SessionInfo]\r\nDescription=Tokyo prod\r\n[CONNECTION]\r\nProtocol=SSH\r\nHost=54.248.10.22\r\nPort=2222\r\n[CONNECTION:AUTHENTICATION]\r\nUserName=ubuntu\r\nMethod=PublicKey\r\nUserKey=aws-tokyo\r\n";
        let mut utf16_bytes = vec![0xFFu8, 0xFEu8];
        for code_unit in xsh_str.encode_utf16() {
            utf16_bytes.extend_from_slice(&code_unit.to_le_bytes());
        }
        let decoded = decode_text_bytes(&utf16_bytes);
        let xsh = parse_xshell_ini(&decoded, "AWS-Tokyo", "AWS").expect("xshell");
        assert_eq!(xsh.hostname, "54.248.10.22");
        assert_eq!(xsh.port, 2222);

        // 2. FinalShell JSON + folder map
        let mut folders = HashMap::new();
        folders.insert("dir_1".to_string(), "阿里云".to_string());
        let fs_raw = r#"{"name":"上海-Core","host":"47.98.10.5","port":22,"user_name":"root","authentication_type":1,"parent_id":"dir_1","type":101}"#;
        let fs_host = parse_finalshell_json(fs_raw, &folders, None, false).expect("finalshell");
        assert_eq!(fs_host.group, "阿里云");

        // 3. Termius CSV
        let csv = "Groups,Label,Tags,Hostname/IP,Protocol,Port,Username,Password\nProduction,GCP-Edge,\"debian,prod\",35.229.10.8,ssh,22,ops,secret123\n";
        let termius = parse_csv_hosts(csv, "termius");
        assert_eq!(termius.len(), 1);
        assert_eq!(termius[0].password.as_deref(), Some("secret123"));

        // 4. MobaXterm .mxtsessions
        let moba = "[Bookmarks_1]\nSubRep=Tencent\\SG\nSG-CDN=#109#0%43.134.10.2%22%root%%-1%-1\n";
        let moba_hosts = parse_mobaxterm(moba);
        assert_eq!(moba_hosts.len(), 1);
        assert_eq!(moba_hosts[0].group, "Tencent/SG");

        // 5. Electerm native .nedb
        let nedb = "{\"title\":\"HK-Node\",\"host\":\"47.242.1.9\",\"port\":22,\"username\":\"root\",\"type\":\"ssh\"}\n";
        let el = parse_electerm_nedb(nedb);
        assert_eq!(el.len(), 1);
        assert_eq!(el[0].name, "HK-Node");

        // 6. SecureCRT .ini
        let scrt = "S:\"Protocol Name\"=SSH2\nS:\"Hostname\"=10.0.1.9\nS:\"Username\"=admin\nD:\"[SSH2] Port\"=000008ae\n";
        let sc = parse_securecrt_ini(scrt, "Core-GW", "Prod").expect("securecrt");
        assert_eq!(sc.port, 2222);

        // 7. PuTTY .reg export
        let reg = "[HKEY_CURRENT_USER\\Software\\SimonTatham\\PuTTY\\Sessions\\AWS%20Tokyo]\n\"HostName\"=\"3.112.1.5\"\n\"UserName\"=\"admin\"\n\"Protocol\"=\"ssh\"\n\"PortNumber\"=dword:00000016\n";
        let putty_reg = parse_putty_reg(reg);
        assert_eq!(putty_reg.len(), 1);
        assert_eq!(putty_reg[0].name, "AWS Tokyo");
        assert_eq!(putty_reg[0].port, 22);

        // 8. Auto-detect text paste: INI starting with `[CONNECTION]` & multi-line Electerm NDJSON
        let ini_preview = preview_from_text("", "[CONNECTION]\nHost=10.20.30.40\nPort=2200\n", &[])
            .expect("xshell paste");
        assert_eq!(ini_preview.candidates.len(), 1);
        assert_eq!(ini_preview.candidates[0].hostname, "10.20.30.40");
        assert_eq!(ini_preview.candidates[0].port, 2200);

        let nedb_paste = concat!(
            "{\"title\":\"Node-A\",\"host\":\"1.1.1.1\",\"port\":22,\"username\":\"root\",\"type\":\"ssh\"}\n",
            "{\"title\":\"Node-B\",\"host\":\"2.2.2.2\",\"port\":2222,\"username\":\"ops\",\"type\":\"ssh\"}\n",
        );
        let nedb_preview = preview_from_text("", nedb_paste, &[]).expect("electerm ndjson paste");
        assert_eq!(nedb_preview.candidates.len(), 2);
        assert!(nedb_preview.warnings.is_empty());
    }
}
