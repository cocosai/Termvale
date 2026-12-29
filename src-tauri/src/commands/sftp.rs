use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{DirListing, TransferProgressEvent};
use std::sync::Arc;
use tauri::State;
use tauri::ipc::Channel;

#[tauri::command]
pub async fn local_list_dir(
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<DirListing, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.list_local_dir(path.as_deref()))
        .await
        .map_err(|e| CoreError::Sftp(format!("local dir task failed: {e}")))?
}

#[tauri::command]
pub async fn sftp_list_dir(
    state: State<'_, AppState>,
    session_id: String,
    path: Option<String>,
) -> Result<DirListing, CoreError> {
    state.core.sftp_list_dir(&session_id, path.as_deref()).await
}

#[tauri::command]
pub async fn sftp_mkdir(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> Result<(), CoreError> {
    state.core.sftp_mkdir(&session_id, &path).await
}

#[tauri::command]
pub async fn sftp_rename(
    state: State<'_, AppState>,
    session_id: String,
    old_path: String,
    new_path: String,
) -> Result<(), CoreError> {
    state
        .core
        .sftp_rename(&session_id, &old_path, &new_path)
        .await
}

#[tauri::command]
pub async fn sftp_delete(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), CoreError> {
    state.core.sftp_delete(&session_id, &path, is_dir).await
}

#[tauri::command]
pub async fn sftp_chmod(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    mode_octal: u32,
) -> Result<(), CoreError> {
    state.core.sftp_chmod(&session_id, &path, mode_octal).await
}

#[tauri::command]
pub async fn sftp_read_text(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> Result<String, CoreError> {
    state.core.sftp_read_text(&session_id, &path).await
}

#[tauri::command]
pub async fn sftp_write_text(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    content: String,
) -> Result<(), CoreError> {
    state
        .core
        .sftp_write_text(&session_id, &path, &content)
        .await
}

#[tauri::command]
pub async fn sftp_upload(
    state: State<'_, AppState>,
    session_id: String,
    local_path: String,
    remote_path: String,
    transfer_id: Option<String>,
    on_progress: Channel<TransferProgressEvent>,
) -> Result<String, CoreError> {
    let sink = Arc::new(move |ev: TransferProgressEvent| {
        let _ = on_progress.send(ev);
    });
    state
        .core
        .sftp_upload(&session_id, &local_path, &remote_path, transfer_id, sink)
        .await
}

#[tauri::command]
pub async fn sftp_download(
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
    local_path: String,
    transfer_id: Option<String>,
    on_progress: Channel<TransferProgressEvent>,
) -> Result<String, CoreError> {
    let sink = Arc::new(move |ev: TransferProgressEvent| {
        let _ = on_progress.send(ev);
    });
    state
        .core
        .sftp_download(&session_id, &remote_path, &local_path, transfer_id, sink)
        .await
}

#[tauri::command]
pub fn sftp_cancel_transfer(state: State<'_, AppState>, transfer_id: String) {
    state.core.sftp_cancel_transfer(&transfer_id);
}
