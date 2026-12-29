use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{LogCategory, LogEntry, LogLevel};
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn logs_list(
    state: State<'_, AppState>,
    level: Option<LogLevel>,
    category: Option<LogCategory>,
    query: Option<String>,
) -> Vec<LogEntry> {
    state.core.list_logs(level, category, query.as_deref())
}

#[tauri::command]
pub async fn logs_clear(state: State<'_, AppState>) -> Result<(), CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.clear_logs())
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn logs_export(
    state: State<'_, AppState>,
    file_path: String,
    format: String,
) -> Result<usize, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        let target = PathBuf::from(file_path);
        core.validate_user_export_path(&target, &["log", "txt", "json"])?;
        core.export_logs(&target, &format)
    })
    .await
    .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}
