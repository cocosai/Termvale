use crate::error::CoreResult;
use crate::models::{DirListing, FileEntry};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub struct LocalFsService;

impl LocalFsService {
    pub fn list_dir(path: Option<&str>) -> CoreResult<DirListing> {
        let target: PathBuf = match path.map(str::trim).filter(|p| !p.is_empty()) {
            Some("__roots__") => return Ok(list_system_roots()),
            Some(p) => PathBuf::from(p),
            None => default_local_dir(),
        };

        let canonical = fs::canonicalize(&target).unwrap_or(target);
        let display_path = strip_windows_verbatim_prefix(&canonical);

        let mut entries = Vec::new();
        for item in fs::read_dir(&canonical)? {
            let Ok(entry) = item else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            let entry_path = strip_windows_verbatim_prefix(&entry.path());
            let is_symlink = entry.file_type().map(|ft| ft.is_symlink()).unwrap_or(false);
            // Follow symlinks on Unix/Windows so symlinks pointing to directories are browsable.
            let meta = if is_symlink {
                match fs::metadata(entry.path()).or_else(|_| entry.metadata()) {
                    Ok(m) => m,
                    Err(_) => continue,
                }
            } else {
                match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => continue,
                }
            };

            let is_dir = meta.is_dir();
            let modified_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64);

            let (permissions, permissions_display) = format_local_permissions(&meta, is_dir);

            entries.push(FileEntry {
                name,
                path: entry_path,
                is_dir,
                is_symlink,
                size: if is_dir { 0 } else { meta.len() },
                modified_at,
                permissions,
                permissions_display,
            });
        }

        sort_file_entries(&mut entries);

        let parent = Path::new(&display_path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .or_else(|| {
                #[cfg(windows)]
                {
                    Some("__roots__".to_string())
                }
                #[cfg(not(windows))]
                {
                    None
                }
            });

        Ok(DirListing {
            path: display_path,
            parent,
            entries,
        })
    }
}

/// Resolves the initial local directory cleanly (preferring readable shared storage on Android).
fn default_local_dir() -> PathBuf {
    #[cfg(target_os = "android")]
    {
        for candidate in ["/storage/emulated/0", "/storage/emulated/0/Download", "/sdcard"] {
            let p = Path::new(candidate);
            if p.is_dir() && fs::read_dir(p).is_ok() {
                return p.to_path_buf();
            }
        }
    }
    dirs::home_dir()
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Shared zero-allocation directory-first ASCII case-insensitive sorter used by Local FS & SFTP.
pub(crate) fn sort_file_entries(entries: &mut [FileEntry]) {
    entries.sort_unstable_by(|a, b| {
        b.is_dir.cmp(&a.is_dir).then_with(|| {
            for (ca, cb) in a.name.bytes().zip(b.name.bytes()) {
                let ord = ca.to_ascii_lowercase().cmp(&cb.to_ascii_lowercase());
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
            }
            a.name
                .len()
                .cmp(&b.name.len())
                .then_with(|| a.name.cmp(&b.name))
        })
    });
}

fn list_system_roots() -> DirListing {
    #[cfg(windows)]
    {
        let mut entries = Vec::new();
        for letter in b'A'..=b'Z' {
            let root = format!("{}:\\", letter as char);
            if Path::new(&root).exists() {
                entries.push(FileEntry {
                    name: root.clone(),
                    path: root,
                    is_dir: true,
                    is_symlink: false,
                    size: 0,
                    modified_at: None,
                    permissions: None,
                    permissions_display: "drive".to_string(),
                });
            }
        }
        DirListing {
            path: "__roots__".to_string(),
            parent: None,
            entries,
        }
    }
    #[cfg(not(windows))]
    {
        LocalFsService::list_dir(Some("/")).unwrap_or(DirListing {
            path: "/".to_string(),
            parent: None,
            entries: vec![],
        })
    }
}

fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let s = path.to_string_lossy().into_owned();
    #[cfg(windows)]
    {
        if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{unc}");
        }
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    s
}

fn format_local_permissions(meta: &fs::Metadata, is_dir: bool) -> (Option<u32>, String) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = meta.permissions().mode() & 0o7777;
        let mut out = String::with_capacity(10);
        out.push(if is_dir { 'd' } else { '-' });
        for shift in [6, 3, 0] {
            let bits = (mode >> shift) & 0b111;
            out.push(if bits & 4 != 0 { 'r' } else { '-' });
            out.push(if bits & 2 != 0 { 'w' } else { '-' });
            out.push(if bits & 1 != 0 { 'x' } else { '-' });
        }
        (Some(mode), out)
    }
    #[cfg(not(unix))]
    {
        let ro = meta.permissions().readonly();
        let display = match (is_dir, ro) {
            (true, true) => "dr-x".to_string(),
            (true, false) => "drwx".to_string(),
            (false, true) => "-r--".to_string(),
            (false, false) => "-rw-".to_string(),
        };
        (None, display)
    }
}
