use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::ServerTelemetry;
use tauri::State;

#[tauri::command]
pub async fn monitor_snapshot(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<ServerTelemetry, CoreError> {
    state.core.monitor_snapshot(&session_id).await
}

#[tauri::command]
pub async fn monitor_detect_host_os(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Option<String>, CoreError> {
    state.core.detect_host_os(&session_id).await
}

#[tauri::command]
pub async fn monitor_kill_process(
    state: State<'_, AppState>,
    session_id: String,
    pid: u32,
    force: bool,
) -> Result<(), CoreError> {
    state
        .core
        .monitor_kill_process(&session_id, pid, force)
        .await
}
