use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub group_id: Option<String>,
    pub pinned: bool,
    pub file_path: Option<String>,
    pub format: String,
    pub content_json: String,
    pub plain_preview: String,
    pub updated_at: String,
    pub created_at: String,
}

fn default_font_weight() -> i32 {
    400
}

fn default_font_style() -> String {
    "normal".to_string()
}

fn default_false() -> bool {
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionState {
    pub open_tab_ids: Vec<String>,
    pub active_tab_id: Option<String>,
    pub sidebar_open: bool,
    pub theme: String,
    pub word_wrap: bool,
    pub status_bar_visible: bool,
    #[serde(default = "default_false")]
    pub auto_save_on_switch: bool,
    pub zoom_level: i32,
    pub font_family: String,
    #[serde(default = "default_font_weight")]
    pub font_weight: i32,
    #[serde(default = "default_font_style")]
    pub font_style: String,
    pub font_size: i32,
}

impl Default for SessionState {
    fn default() -> Self {
        Self {
            open_tab_ids: Vec::new(),
            active_tab_id: None,
            sidebar_open: false,
            theme: "system".to_string(),
            word_wrap: true,
            status_bar_visible: true,
            auto_save_on_switch: false,
            zoom_level: 100,
            font_family: "Consolas".to_string(),
            font_weight: 400,
            font_style: "normal".to_string(),
            font_size: 14,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceState {
    pub groups: Vec<Group>,
    pub notes: Vec<Note>,
    pub session: SessionState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedMediaResult {
    pub id: String,
    pub path: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFileContent {
    pub title: String,
    pub file_path: String,
    pub format: String,
    pub content_json: String,
    pub plain_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontStyleInfo {
    pub name: String,
    pub weight: i32,
    pub style: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFontFamily {
    pub family: String,
    pub styles: Vec<FontStyleInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiStatus {
    pub provider: String,
    pub endpoint: String,
    pub running: bool,
    pub installed_cli: Option<String>,
    pub models: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamEvent {
    pub request_id: String,
    pub delta: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPullProgress {
    pub status: String,
    pub percent: Option<u8>,
    pub detail: Option<String>,
    pub done: bool,
}
