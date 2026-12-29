use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{
    ConnectRequest, SessionInfo, SessionStreamEvent, TunnelCreateRequest, TunnelInfo,
};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use std::sync::Arc;
use tauri::State;
use tauri::ipc::Channel;

#[tauri::command]
pub async fn ssh_connect(
    state: State<'_, AppState>,
    req: ConnectRequest,
    on_event: Channel<SessionStreamEvent>,
) -> Result<SessionInfo, CoreError> {
    let sink = Arc::new(move |ev: SessionStreamEvent| {
        let _ = on_event.send(ev);
    });
    state.core.connect_ssh(req, sink).await
}

/// Accepts compact Base64 payload (`dataB64`) or legacy byte array (`data`) to minimize IPC JSON bloat.
#[tauri::command]
pub async fn ssh_write(
    state: State<'_, AppState>,
    session_id: String,
    data_b64: Option<String>,
    data: Option<Vec<u8>>,
) -> Result<(), CoreError> {
    let bytes = if let Some(b64) = data_b64 {
        B64.decode(b64)
            .map_err(|e| CoreError::InvalidInput(format!("invalid base64 input: {e}")))?
    } else if let Some(raw) = data {
        raw
    } else {
        return Ok(());
    };
    state.core.write_ssh(&session_id, bytes).await
}

#[tauri::command]
pub async fn ssh_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), CoreError> {
    state.core.resize_ssh(&session_id, cols, rows).await
}

#[tauri::command]
pub async fn ssh_disconnect(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<(), CoreError> {
    state.core.disconnect_ssh(&session_id).await
}

#[tauri::command]
pub fn ssh_list_sessions(state: State<'_, AppState>) -> Vec<SessionInfo> {
    state.core.list_sessions()
}

#[tauri::command]
pub async fn tunnels_start(
    state: State<'_, AppState>,
    req: TunnelCreateRequest,
) -> Result<TunnelInfo, CoreError> {
    state.core.start_tunnel(req).await
}

#[tauri::command]
pub fn tunnels_list(state: State<'_, AppState>, session_id: Option<String>) -> Vec<TunnelInfo> {
    state.core.list_tunnels(session_id.as_deref())
}

#[tauri::command]
pub async fn tunnels_stop(
    state: State<'_, AppState>,
    tunnel_id: String,
) -> Result<bool, CoreError> {
    state.core.stop_tunnel(&tunnel_id).await
}
