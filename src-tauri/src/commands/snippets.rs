use crate::state::AppState;
use aether_core::error::CoreError;
use aether_core::models::{Snippet, SnippetUpsertRequest};
use tauri::State;

#[tauri::command]
pub fn snippets_list(state: State<'_, AppState>) -> Vec<Snippet> {
    state.core.list_snippets()
}

#[tauri::command]
pub async fn snippets_upsert(
    state: State<'_, AppState>,
    req: SnippetUpsertRequest,
) -> Result<Snippet, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.upsert_snippet(req))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}

#[tauri::command]
pub async fn snippets_delete(state: State<'_, AppState>, id: String) -> Result<bool, CoreError> {
    let core = state.core.clone();
    tokio::task::spawn_blocking(move || core.delete_snippet(&id))
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?
}
