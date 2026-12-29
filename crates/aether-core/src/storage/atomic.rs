use crate::error::CoreResult;
use chrono::Utc;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

fn unique_tmp_path(target: &Path) -> PathBuf {
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "aether".to_string());
    target.with_file_name(format!(".{name}.tmp.{pid}.{seq}"))
}

fn rename_with_retry(src: &Path, dst: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        let mut last_err = None;
        for attempt in 0..6u32 {
            match fs::rename(src, dst) {
                Ok(()) => return Ok(()),
                Err(err) => {
                    let retryable = err.kind() == std::io::ErrorKind::PermissionDenied
                        || matches!(err.raw_os_error(), Some(5 | 32));
                    if !retryable || attempt == 5 {
                        return Err(err);
                    }
                    last_err = Some(err);
                    std::thread::sleep(std::time::Duration::from_millis(15 * (attempt as u64 + 1)));
                }
            }
        }
        Err(last_err.unwrap_or_else(|| {
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "rename retry exhausted",
            )
        }))
    }
    #[cfg(not(windows))]
    {
        fs::rename(src, dst)
    }
}

/// Writes bytes to a unique sibling temporary file, fsyncs it, and atomically replaces `path`.
/// On Unix, when `restrictive_perms` is true, creates the file with mode `0o600` directly
/// (eliminating TOCTOU permission windows).
pub fn write_bytes_atomic(path: &Path, bytes: &[u8], restrictive_perms: bool) -> CoreResult<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)?;
    }
    let tmp = unique_tmp_path(path);

    let write_res = (|| -> CoreResult<()> {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        if restrictive_perms {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        #[cfg(not(unix))]
        let _ = restrictive_perms;

        let mut file = opts.open(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }

    if let Err(err) = rename_with_retry(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(err.into());
    }

    Ok(())
}

/// Serializes `value` as pretty JSON and writes it crash-safely via unique temp + fsync + rename.
pub fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> CoreResult<()> {
    let content = serde_json::to_vec_pretty(value)?;
    write_bytes_atomic(path, &content, true)
}

/// Reads JSON or returns `T::default()` if the file does not exist or is empty.
/// If existing JSON is corrupted, preserves a timestamped `.corrupt.bak` copy so data is never lost.
pub fn read_json_or_default<T: DeserializeOwned + Default>(
    path: &Path,
    recover_corrupt: bool,
) -> CoreResult<T> {
    if !path.exists() {
        return Ok(T::default());
    }
    let raw = fs::read_to_string(path)?;
    if raw.trim().is_empty() {
        return Ok(T::default());
    }
    match serde_json::from_str::<T>(&raw) {
        Ok(val) => Ok(val),
        Err(err) => {
            let stamp = Utc::now().format("%Y%m%dT%H%M%S");
            let bak = path.with_file_name(format!(
                "{}.corrupt.{stamp}.bak",
                path.file_name()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "data.json".into())
            ));
            let _ = fs::copy(path, &bak);
            if recover_corrupt {
                Ok(T::default())
            } else {
                Err(err.into())
            }
        }
    }
}
