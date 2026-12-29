use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DesktopIconStyle {
    Prism,
    Pixel,
    #[default]
    Layers,
    Mono,
    #[serde(other)]
    Classic,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DesktopIconMode {
    Light,
    Dark,
    #[default]
    #[serde(other)]
    Auto,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BackgroundMode {
    Contain,
    Tile,
    Stretch,
    Center,
    #[default]
    #[serde(other)]
    Cover,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceSettings {
    pub theme: String,
    pub desktop_icon_style: DesktopIconStyle,
    pub desktop_icon_mode: DesktopIconMode,
    pub accent_color: String,
    pub background_image_path: Option<String>,
    pub background_mode: BackgroundMode,
    pub background_offset_x: f64,
    pub background_offset_y: f64,
    pub background_zoom: u32,
    pub background_opacity: f32,
    pub background_blur: u32,
    pub surface_opacity: f32,
    pub custom_canvas_bg: Option<String>,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            desktop_icon_style: DesktopIconStyle::default(),
            desktop_icon_mode: DesktopIconMode::default(),
            accent_color: "#6c72ff".to_string(),
            background_image_path: None,
            background_mode: BackgroundMode::default(),
            background_offset_x: 0.0,
            background_offset_y: 0.0,
            background_zoom: 100,
            background_opacity: 0.24,
            background_blur: 14,
            surface_opacity: 0.9,
            custom_canvas_bg: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TerminalAnsiPalette {
    pub selection_background: String,
    pub black: String,
    pub red: String,
    pub green: String,
    pub yellow: String,
    pub blue: String,
    pub magenta: String,
    pub cyan: String,
    pub white: String,
    pub bright_black: String,
    pub bright_red: String,
    pub bright_green: String,
    pub bright_yellow: String,
    pub bright_blue: String,
    pub bright_magenta: String,
    pub bright_cyan: String,
    pub bright_white: String,
}

impl Default for TerminalAnsiPalette {
    fn default() -> Self {
        Self {
            selection_background: "#6c72ff".to_string(),
            black: "#181c28".to_string(),
            red: "#f46c7d".to_string(),
            green: "#4ade80".to_string(),
            yellow: "#facc15".to_string(),
            blue: "#60a5fa".to_string(),
            magenta: "#c084fc".to_string(),
            cyan: "#38bdf8".to_string(),
            white: "#d5dced".to_string(),
            bright_black: "#515b74".to_string(),
            bright_red: "#fb7185".to_string(),
            bright_green: "#86efac".to_string(),
            bright_yellow: "#fde047".to_string(),
            bright_blue: "#93c5fd".to_string(),
            bright_magenta: "#d8b4fe".to_string(),
            bright_cyan: "#7dd3fc".to_string(),
            bright_white: "#f8fafc".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TerminalSettings {
    pub preset_id: String,
    pub use_custom_colors: bool,
    pub font_family: String,
    pub font_size: u16,
    pub font_weight: u16,
    pub line_height: f32,
    pub letter_spacing: f32,
    pub foreground_color: String,
    pub background_color: String,
    pub cursor_color: String,
    pub custom_palette: TerminalAnsiPalette,
    pub cursor_style: String,
    pub cursor_blink: bool,
    pub webgl_renderer: bool,
    pub scrollback: u32,
    pub right_click_smart_action: bool,
    pub syntax_highlight: bool,
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            preset_id: "aether-obsidian".to_string(),
            use_custom_colors: false,
            font_family: "JetBrains Mono".to_string(),
            font_size: 14,
            font_weight: 400,
            line_height: 1.32,
            letter_spacing: 0.0,
            foreground_color: "#e4e8f4".to_string(),
            background_color: "#0c0e15".to_string(),
            cursor_color: "#818cf8".to_string(),
            custom_palette: TerminalAnsiPalette::default(),
            cursor_style: "bar".to_string(),
            cursor_blink: true,
            webgl_renderer: true,
            scrollback: 10000,
            right_click_smart_action: true,
            syntax_highlight: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ShortcutSettings {
    pub preset: String,
    pub smart_ctrl_c: bool,
    pub bindings: BTreeMap<String, String>,
}

impl Default for ShortcutSettings {
    fn default() -> Self {
        let mut bindings = BTreeMap::new();
        bindings.insert("copy".into(), "Ctrl+Shift+C".into());
        bindings.insert("paste".into(), "Ctrl+Shift+V".into());
        bindings.insert("find".into(), "Ctrl+Shift+F".into());
        bindings.insert("newTab".into(), "Ctrl+Shift+T".into());
        bindings.insert("closeTab".into(), "Ctrl+Shift+W".into());
        bindings.insert("nextTab".into(), "Ctrl+Tab".into());
        bindings.insert("prevTab".into(), "Ctrl+Shift+Tab".into());
        bindings.insert("toggleSftp".into(), "Ctrl+Shift+E".into());
        bindings.insert("clearTerminal".into(), "Ctrl+Shift+K".into());
        bindings.insert("zoomIn".into(), "Ctrl+=".into());
        bindings.insert("zoomOut".into(), "Ctrl+-".into());
        bindings.insert("zoomReset".into(), "Ctrl+0".into());

        Self {
            preset: "standard".to_string(),
            smart_ctrl_c: true,
            bindings,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub locale: String,
    pub default_port: u16,
    pub default_keepalive_secs: u64,
    pub auto_reconnect: bool,
    pub allow_remote_geo_lookup: bool,
    pub always_show_mobile_bar: bool,
    pub appearance: AppearanceSettings,
    pub terminal: TerminalSettings,
    pub shortcuts: ShortcutSettings,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            locale: "zh-CN".to_string(),
            default_port: 22,
            default_keepalive_secs: 30,
            auto_reconnect: true,
            allow_remote_geo_lookup: false,
            always_show_mobile_bar: false,
            appearance: AppearanceSettings::default(),
            terminal: TerminalSettings::default(),
            shortcuts: ShortcutSettings::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wallpaper_preferences_upgrade_and_round_trip() {
        let mut settings: AppSettings = serde_json::from_str(
            r#"{"appearance":{"backgroundImagePath":"old.png","backgroundBlur":5}}"#,
        )
        .unwrap();
        let appearance = &mut settings.appearance;
        assert_eq!(appearance.background_mode, BackgroundMode::Cover);
        assert_eq!(appearance.background_offset_x, 0.0);
        assert_eq!(appearance.background_offset_y, 0.0);
        assert_eq!(appearance.background_zoom, 100);
        appearance.background_mode = BackgroundMode::Tile;
        appearance.background_offset_x = -21.3;
        appearance.background_offset_y = 8.0;
        appearance.background_zoom = 65;
        let mut encoded = serde_json::to_value(settings).unwrap();
        assert_eq!(encoded["appearance"]["backgroundMode"], "tile");
        let loaded: AppSettings = serde_json::from_value(encoded.clone()).unwrap();
        assert_eq!(
            loaded.appearance.background_image_path.as_deref(),
            Some("old.png")
        );
        assert_eq!(loaded.appearance.background_blur, 5);
        assert_eq!(loaded.appearance.background_mode, BackgroundMode::Tile);
        assert_eq!(loaded.appearance.background_offset_x, -21.3);
        assert_eq!(loaded.appearance.background_offset_y, 8.0);
        assert_eq!(loaded.appearance.background_zoom, 65);
        encoded["appearance"]["backgroundMode"] = "unknown".into();
        let loaded: AppSettings = serde_json::from_value(encoded).unwrap();
        assert_eq!(loaded.appearance.background_mode, BackgroundMode::Cover);
    }

    #[test]
    fn desktop_icon_preferences_upgrade_and_round_trip() {
        let mut settings: AppSettings =
            serde_json::from_str(r##"{"appearance":{"theme":"light","accentColor":"#123456"}}"##)
                .unwrap();
        assert_eq!(
            settings.appearance.desktop_icon_style,
            DesktopIconStyle::Layers
        );
        assert_eq!(settings.appearance.desktop_icon_mode, DesktopIconMode::Auto);
        settings.appearance.desktop_icon_mode = DesktopIconMode::Dark;
        let encoded = serde_json::to_value(settings).unwrap();
        assert_eq!(encoded["appearance"]["desktopIconStyle"], "layers");
        let loaded: AppSettings = serde_json::from_value(encoded).unwrap();
        assert_eq!(loaded.appearance.desktop_icon_mode, DesktopIconMode::Dark);
        assert_eq!(loaded.appearance.accent_color, "#123456");

        let legacy: AppSettings =
            serde_json::from_str(r##"{"appearance":{"desktopIconStyle":"sunset"}}"##)
                .unwrap();
        assert_eq!(legacy.appearance.desktop_icon_style, DesktopIconStyle::Classic);
    }
}
