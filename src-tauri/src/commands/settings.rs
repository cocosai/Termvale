use crate::state::AppState;
use aether_core::BackupRestoreSummary;
use aether_core::error::CoreError;
use aether_core::models::AppSettings;
use aether_core::storage::atomic::write_bytes_atomic;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};

const MAX_TEXT_EXPORT_BYTES: usize = 20 * 1024 * 1024;

/// Strictly grants Tauri asset protocol read access ONLY to a verified non-symlink image file
/// chosen as the user's wallpaper.
/// Note: We intentionally do NOT call `Scope::forbid_file` on previous wallpapers because
/// Tauri's `Scope` treats `forbidden_patterns` as a permanent process-wide blacklist with no
/// `unforbid` API, which would permanently break re-selecting a previously used wallpaper.
pub fn allow_wallpaper_asset(app: &AppHandle, raw_path: Option<&str>) {
    let Some(path_str) = raw_path.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    let raw = Path::new(path_str);
    // Reject symlinks to prevent `fake.png -> sensitive_file` extension bypass.
    let Ok(lmeta) = fs::symlink_metadata(raw) else {
        return;
    };
    if lmeta.file_type().is_symlink() || !lmeta.is_file() {
        return;
    }
    let Ok(canonical) = fs::canonicalize(raw) else {
        return;
    };
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let is_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif" | "bmp"
    );
    if !is_image || !canonical.is_file() {
        return;
    }

    let scope = app.asset_protocol_scope();
    let _ = scope.allow_file(&canonical);
    // Also allow raw user path when Windows verbatim prefix (`\\?\`) differs from UI path.
    if raw != canonical.as_path() {
        let _ = scope.allow_file(raw);
    }
}

#[tauri::command]
pub fn settings_get(app: AppHandle, state: State<'_, AppState>) -> AppSettings {
    let settings = state.core.get_settings();
    allow_wallpaper_asset(&app, settings.appearance.background_image_path.as_deref());
    settings
}

#[tauri::command]
pub async fn settings_save(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, CoreError> {
    allow_wallpaper_asset(&app, settings.appearance.background_image_path.as_deref());
    let core = state.core.clone();
    #[cfg(desktop)]
    let previous = super::icons::selection(&core.get_settings().appearance);
    let saved = tokio::task::spawn_blocking(move || core.save_settings(settings))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))??;
    #[cfg(desktop)]
    if previous != super::icons::selection(&saved.appearance) {
        super::icons::apply_window_icon(&app, &saved.appearance);
    }
    Ok(saved)
}

#[tauri::command]
pub async fn settings_reset(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSettings, CoreError> {
    allow_wallpaper_asset(&app, None);
    let core = state.core.clone();
    let reset = tokio::task::spawn_blocking(move || core.reset_settings())
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))??;
    #[cfg(desktop)]
    super::icons::apply_window_icon(&app, &reset.appearance);
    Ok(reset)
}

#[tauri::command]
pub async fn vault_export_backup(
    state: State<'_, AppState>,
    file_path: String,
    passphrase: String,
) -> Result<(), CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        let target = PathBuf::from(&file_path);
        core.validate_user_export_path(&target, &["aether", "json"])?;
        let blob = core.export_encrypted_backup(&passphrase)?;
        write_bytes_atomic(&target, blob.as_bytes(), true)?;
        Ok(())
    })
    .await
    .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn vault_import_backup(
    state: State<'_, AppState>,
    file_path: String,
    passphrase: String,
) -> Result<BackupRestoreSummary, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        let meta = fs::metadata(&file_path)?;
        if meta.len() > 20 * 1024 * 1024 {
            return Err(CoreError::InvalidInput(
                "Backup file exceeds 20 MB limit".into(),
            ));
        }
        let blob = fs::read_to_string(&file_path)?;
        core.import_encrypted_backup(&passphrase, &blob)
    })
    .await
    .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn vault_export_backup_blob(
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<String, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.export_encrypted_backup(&passphrase))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn vault_import_backup_blob(
    state: State<'_, AppState>,
    passphrase: String,
    blob: String,
) -> Result<BackupRestoreSummary, CoreError> {
    if blob.len() > MAX_TEXT_EXPORT_BYTES {
        return Err(CoreError::InvalidInput(
            "Backup file exceeds 20 MB limit".into(),
        ));
    }
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.import_encrypted_backup(&passphrase, &blob))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

/// Saves exported terminal transcript text atomically to a validated user export path.
#[tauri::command]
pub async fn save_text_file(
    state: State<'_, AppState>,
    file_path: String,
    content: String,
) -> Result<usize, CoreError> {
    if content.len() > MAX_TEXT_EXPORT_BYTES {
        return Err(CoreError::InvalidInput(
            "Exported text exceeds 20 MB limit".into(),
        ));
    }
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        let target = PathBuf::from(&file_path);
        core.validate_user_export_path(&target, &["log", "txt", "md", "json", "csv"])?;
        let len = content.len();
        write_bytes_atomic(&target, content.as_bytes(), false)?;
        Ok(len)
    })
    .await
    .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}
