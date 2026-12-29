use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{
    KeyGenerateRequest, KeyImportRequest, KeyUpdateRequest, LocalKeyCandidate, SshKeyMeta,
};
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn keys_list(state: State<'_, AppState>) -> Vec<SshKeyMeta> {
    state.core.list_keys()
}

#[tauri::command]
pub async fn keys_discover_local(
    state: State<'_, AppState>,
) -> Result<Vec<LocalKeyCandidate>, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.discover_local_keys())
        .await
        .map_err(|e| CoreError::Key(format!("local key scan failed: {e}")))
}

#[tauri::command]
pub async fn keys_generate(
    state: State<'_, AppState>,
    req: KeyGenerateRequest,
) -> Result<SshKeyMeta, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.generate_key(req))
        .await
        .map_err(|e| CoreError::Key(format!("key task failed: {e}")))?
}

#[tauri::command]
pub async fn keys_import(
    state: State<'_, AppState>,
    req: KeyImportRequest,
) -> Result<SshKeyMeta, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.import_key(req))
        .await
        .map_err(|e| CoreError::Key(format!("key import task failed: {e}")))?
}

#[tauri::command]
pub async fn keys_import_file(
    state: State<'_, AppState>,
    name: String,
    file_path: String,
    passphrase: Option<String>,
) -> Result<SshKeyMeta, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || {
        core.import_key_from_file(name, &PathBuf::from(file_path), passphrase)
    })
    .await
    .map_err(|e| CoreError::Key(format!("key file import task failed: {e}")))?
}

#[tauri::command]
pub async fn keys_update(
    state: State<'_, AppState>,
    req: KeyUpdateRequest,
) -> Result<SshKeyMeta, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.update_key(req))
        .await
        .map_err(|e| CoreError::Key(format!("key update task failed: {e}")))?
}

#[tauri::command]
pub async fn keys_delete(state: State<'_, AppState>, key_id: String) -> Result<(), CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.delete_key(&key_id))
        .await
        .map_err(|e| CoreError::Key(format!("key delete task failed: {e}")))?
}
