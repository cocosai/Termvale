use serde::{Deserialize, Serialize};

/// Reusable command snippet that can be sent to the active terminal or broadcast across sessions.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub command: String,
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_auto_enter")]
    pub auto_enter: bool,
    pub created_at: String,
    pub updated_at: String,
}

fn default_auto_enter() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetUpsertRequest {
    pub id: Option<String>,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_auto_enter")]
    pub auto_enter: bool,
}
