use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{
    HostProfile, HostUpsertRequest, ImportHostCandidate, ImportPreviewResult,
};
use aether_core::storage::KnownHostEntry;
use tauri::State;

#[tauri::command]
pub fn hosts_list(state: State<'_, AppState>) -> Vec<HostProfile> {
    state.core.list_hosts()
}

#[tauri::command]
pub async fn hosts_upsert(
    state: State<'_, AppState>,
    req: HostUpsertRequest,
) -> Result<HostProfile, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.upsert_host(req))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn hosts_delete(state: State<'_, AppState>, host_id: String) -> Result<(), CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.delete_host(&host_id))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn hosts_import_ssh_config(
    state: State<'_, AppState>,
) -> Result<Vec<HostProfile>, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.import_ssh_config())
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn hosts_preview_import_paths(
    state: State<'_, AppState>,
    source_id: String,
    paths: Vec<String>,
) -> Result<ImportPreviewResult, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.preview_import_paths(&source_id, paths))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn hosts_preview_import_text(
    state: State<'_, AppState>,
    source_id: String,
    content: String,
) -> Result<ImportPreviewResult, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.preview_import_text(&source_id, &content))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn hosts_commit_import(
    state: State<'_, AppState>,
    candidates: Vec<ImportHostCandidate>,
    override_group: Option<String>,
    batch_id: Option<String>,
    selected_indices: Option<Vec<usize>>,
) -> Result<Vec<HostProfile>, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        core.commit_import_hosts(candidates, override_group, batch_id, selected_indices)
    })
    .await
    .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub fn known_hosts_list(state: State<'_, AppState>) -> Vec<KnownHostEntry> {
    state.core.list_known_hosts()
}

#[tauri::command]
pub async fn known_hosts_forget(state: State<'_, AppState>, id: String) -> Result<bool, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.forget_known_host(&id))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}
