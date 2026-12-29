use crate::state::AppState;
use aether_core::models::{AppearanceSettings, DesktopIconMode, DesktopIconStyle};
use std::io::Cursor;
use tauri::{AppHandle, Manager, State, image::Image};

const DEFAULT_DARK_ACCENT: &str = "#6c72ff";
const DEFAULT_LIGHT_ACCENT: &str = "#4f46e5";

const CURATED_ACCENT_PAIRS: &[(&str, &str)] = &[
    ("#6c72ff", "#4f46e5"),
    ("#38bdf8", "#0284c7"),
    ("#34d399", "#059669"),
    ("#a78bfa", "#7c3aed"),
    ("#fbbf24", "#d97706"),
    ("#fb7185", "#e11d48"),
];

pub fn selection(appearance: &AppearanceSettings) -> (DesktopIconStyle, bool, String) {
    let light = match appearance.desktop_icon_mode {
        DesktopIconMode::Auto => appearance.theme == "light",
        DesktopIconMode::Light => true,
        DesktopIconMode::Dark => false,
    };
    let resolved_accent = if matches!(appearance.desktop_icon_style, DesktopIconStyle::Mono) {
        String::new()
    } else {
        resolve_accent_for_icon_tone(&appearance.accent_color, light).0
    };
    (appearance.desktop_icon_style, light, resolved_accent)
}

fn parse_hex_rgb(value: &str) -> Option<[u8; 3]> {
    let trimmed = value.trim().strip_prefix('#')?;
    if trimmed.len() == 3 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        let b = trimmed.as_bytes();
        let expand = |h: u8| -> Option<u8> {
            let s = [h, h];
            u8::from_str_radix(std::str::from_utf8(&s).ok()?, 16).ok()
        };
        return Some([expand(b[0])?, expand(b[1])?, expand(b[2])?]);
    }
    if trimmed.len() == 6 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = u8::from_str_radix(&trimmed[0..2], 16).ok()?;
        let g = u8::from_str_radix(&trimmed[2..4], 16).ok()?;
        let b = u8::from_str_radix(&trimmed[4..6], 16).ok()?;
        return Some([r, g, b]);
    }
    None
}

fn format_hex_rgb([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn relative_luminance([r, g, b]: [u8; 3]) -> f64 {
    let chan = |c: u8| -> f64 {
        let s = f64::from(c) / 255.0;
        if s <= 0.03928 {
            s / 12.92
        } else {
            ((s + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}

fn contrast_ratio(lum_a: f64, lum_b: f64) -> f64 {
    let (hi, lo) = if lum_a >= lum_b {
        (lum_a, lum_b)
    } else {
        (lum_b, lum_a)
    };
    (hi + 0.05) / (lo + 0.05)
}

fn mix_rgb(a: [u8; 3], b: [u8; 3], weight_b: f64) -> [u8; 3] {
    let t = weight_b.clamp(0.0, 1.0);
    let mix = |ca: u8, cb: u8| -> u8 {
        (f64::from(ca) * (1.0 - t) + f64::from(cb) * t)
            .round()
            .clamp(0.0, 255.0) as u8
    };
    [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])]
}

pub fn resolve_accent_for_icon_tone(raw: &str, light: bool) -> (String, [u8; 3]) {
    let fallback = if light {
        DEFAULT_LIGHT_ACCENT
    } else {
        DEFAULT_DARK_ACCENT
    };
    let rgb = parse_hex_rgb(raw).unwrap_or_else(|| parse_hex_rgb(fallback).unwrap());
    let norm = format_hex_rgb(rgb);

    for &(dark_hex, light_hex) in CURATED_ACCENT_PAIRS {
        if norm == dark_hex || norm == light_hex {
            let chosen = if light { light_hex } else { dark_hex };
            return (chosen.to_string(), parse_hex_rgb(chosen).unwrap());
        }
    }

    let bg_lum = if light { 0.96 } else { 0.012 };
    if contrast_ratio(relative_luminance(rgb), bg_lum) >= 2.6 {
        return (norm, rgb);
    }

    let target = if light { [24, 34, 48] } else { [232, 240, 248] };
    for step in 1..=10 {
        let candidate = mix_rgb(rgb, target, f64::from(step) * 0.1);
        if contrast_ratio(relative_luminance(candidate), bg_lum) >= 2.6 {
            return (format_hex_rgb(candidate), candidate);
        }
    }
    (fallback.to_string(), parse_hex_rgb(fallback).unwrap())
}

fn asset(style: DesktopIconStyle, light: bool) -> (&'static str, &'static [u8]) {
    macro_rules! icon {
        ($name:literal) => {
            if light {
                (
                    concat!($name, "-light.ico"),
                    include_bytes!(concat!(
                        "../../../public/desktop-icons/",
                        $name,
                        "-light.ico"
                    )),
                )
            } else {
                (
                    concat!($name, "-dark.ico"),
                    include_bytes!(concat!(
                        "../../../public/desktop-icons/",
                        $name,
                        "-dark.ico"
                    )),
                )
            }
        };
    }
    match style {
        DesktopIconStyle::Classic => icon!("classic"),
        DesktopIconStyle::Prism => icon!("prism"),
        DesktopIconStyle::Pixel => icon!("pixel"),
        DesktopIconStyle::Layers => icon!("layers"),
        DesktopIconStyle::Mono => icon!("mono"),
    }
}

fn mask_layers(style: DesktopIconStyle, light: bool) -> Option<(&'static [u8], &'static [u8])> {
    macro_rules! pair {
        ($name:literal) => {
            if light {
                (
                    include_bytes!(concat!(
                        "../../../src-tauri/icons/masks/",
                        $name,
                        "-light-base.ico"
                    )),
                    include_bytes!(concat!(
                        "../../../src-tauri/icons/masks/",
                        $name,
                        "-light-mask.ico"
                    )),
                )
            } else {
                (
                    include_bytes!(concat!(
                        "../../../src-tauri/icons/masks/",
                        $name,
                        "-dark-base.ico"
                    )),
                    include_bytes!(concat!(
                        "../../../src-tauri/icons/masks/",
                        $name,
                        "-dark-mask.ico"
                    )),
                )
            }
        };
    }
    match style {
        DesktopIconStyle::Classic => Some(pair!("classic")),
        DesktopIconStyle::Prism => Some(pair!("prism")),
        DesktopIconStyle::Pixel => Some(pair!("pixel")),
        DesktopIconStyle::Layers => Some(pair!("layers")),
        DesktopIconStyle::Mono => None,
    }
}

fn tint_rgba_atop(base_rgba: &mut [u8], mask_rgba: &[u8], accent: [u8; 3]) {
    for (dst, m) in base_rgba.chunks_exact_mut(4).zip(mask_rgba.chunks_exact(4)) {
        if dst[3] == 0 || m[3] == 0 {
            continue;
        }
        let a = f32::from(m[3]) / 255.0;
        let inv = 1.0 - a;
        dst[0] = (f32::from(dst[0]) * inv + f32::from(accent[0]) * a)
            .round()
            .clamp(0.0, 255.0) as u8;
        dst[1] = (f32::from(dst[1]) * inv + f32::from(accent[1]) * a)
            .round()
            .clamp(0.0, 255.0) as u8;
        dst[2] = (f32::from(dst[2]) * inv + f32::from(accent[2]) * a)
            .round()
            .clamp(0.0, 255.0) as u8;
    }
}

fn compose_frame_rgba(
    style: DesktopIconStyle,
    light: bool,
    accent: [u8; 3],
    target_size: u32,
) -> Option<(Vec<u8>, u32, u32)> {
    if let Some((base_bytes, mask_bytes)) = mask_layers(style, light) {
        let base_dir = ico::IconDir::read(Cursor::new(base_bytes)).ok()?;
        let mask_dir = ico::IconDir::read(Cursor::new(mask_bytes)).ok()?;
        let base_entry = base_dir
            .entries()
            .iter()
            .min_by_key(|entry| entry.width().abs_diff(target_size))?;
        let mask_entry = mask_dir
            .entries()
            .iter()
            .find(|entry| entry.width() == base_entry.width())?;
        let base_img = base_entry.decode().ok()?;
        let mask_img = mask_entry.decode().ok()?;
        let mut rgba = base_img.rgba_data().to_vec();
        tint_rgba_atop(&mut rgba, mask_img.rgba_data(), accent);
        return Some((rgba, base_img.width(), base_img.height()));
    }

    let (_, bytes) = asset(style, light);
    let dir = ico::IconDir::read(Cursor::new(bytes)).ok()?;
    let entry = dir
        .entries()
        .iter()
        .min_by_key(|entry| entry.width().abs_diff(target_size))?;
    let image = entry.decode().ok()?;
    Some((
        image.rgba_data().to_vec(),
        image.width(),
        image.height(),
    ))
}

fn compose_ico_bytes(style: DesktopIconStyle, light: bool, accent_hex: &str) -> Result<(String, Vec<u8>), String> {
    let (resolved_hex, accent_rgb) = resolve_accent_for_icon_tone(accent_hex, light);
    let style_name = match style {
        DesktopIconStyle::Classic => "classic",
        DesktopIconStyle::Prism => "prism",
        DesktopIconStyle::Pixel => "pixel",
        DesktopIconStyle::Layers => "layers",
        DesktopIconStyle::Mono => "mono",
    };
    let tone_name = if light { "light" } else { "dark" };

    let Some((base_bytes, mask_bytes)) = mask_layers(style, light) else {
        let (_, bytes) = asset(style, light);
        return Ok((format!("{style_name}-{tone_name}.ico"), bytes.to_vec()));
    };

    let base_dir = ico::IconDir::read(Cursor::new(base_bytes)).map_err(|e| e.to_string())?;
    let mask_dir = ico::IconDir::read(Cursor::new(mask_bytes)).map_err(|e| e.to_string())?;
    let mut out_dir = ico::IconDir::new(ico::ResourceType::Icon);

    for base_entry in base_dir.entries() {
        let width = base_entry.width();
        let mask_entry = mask_dir
            .entries()
            .iter()
            .find(|entry| entry.width() == width)
            .ok_or_else(|| format!("Missing mask frame for width {width}"))?;
        let base_img = base_entry.decode().map_err(|e| e.to_string())?;
        let mask_img = mask_entry.decode().map_err(|e| e.to_string())?;
        let mut rgba = base_img.rgba_data().to_vec();
        tint_rgba_atop(&mut rgba, mask_img.rgba_data(), accent_rgb);
        let composed = ico::IconImage::from_rgba_data(base_img.width(), base_img.height(), rgba);
        let encoded = ico::IconDirEntry::encode_as_png(&composed).map_err(|e| e.to_string())?;
        out_dir.add_entry(encoded);
    }

    let mut buf = Vec::new();
    out_dir.write(&mut buf).map_err(|e| e.to_string())?;
    let hex_tag = resolved_hex.trim_start_matches('#');
    Ok((format!("{style_name}-{tone_name}-{hex_tag}.ico"), buf))
}

pub fn apply_window_icon(app: &AppHandle, appearance: &AppearanceSettings) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let (style, light, resolved_hex) = selection(appearance);
    let (_, accent_rgb) = resolve_accent_for_icon_tone(&resolved_hex, light);
    let scale = window.scale_factor().unwrap_or(1.0);
    let small_size = (scale * 24.0).round().max(16.0) as u32;
    let big_size = (scale * 48.0).round().max(48.0) as u32;

    if let Some((rgba, w, h)) = compose_frame_rgba(style, light, accent_rgb, small_size) {
        let icon = Image::new_owned(rgba, w, h);
        if let Err(error) = window.set_icon(icon) {
            eprintln!("Could not set window small icon: {error}");
        }
    }

    #[cfg(windows)]
    if let Some((big_rgba, bw, bh)) = compose_frame_rgba(style, light, accent_rgb, big_size) {
        let win_clone = window.clone();
        let _ = window.run_on_main_thread(move || {
            win_taskbar::apply_big_icon(&win_clone, big_rgba, bw, bh);
        });
    }
}

#[cfg(windows)]
mod win_taskbar {
    use std::sync::Mutex;
    use tauri::WebviewWindow;
    use windows::Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        UI::WindowsAndMessaging::{
            CreateIconFromResourceEx, DestroyIcon, HICON, ICON_BIG, LR_DEFAULTCOLOR, SendMessageW,
            WM_SETICON,
        },
    };

    static LAST_BIG_ICON: Mutex<Option<isize>> = Mutex::new(None);

    pub fn create_hicon_from_rgba(rgba: Vec<u8>, width: u32, height: u32) -> Result<HICON, String> {
        let image = ico::IconImage::from_rgba_data(width, height, rgba);
        let entry = ico::IconDirEntry::encode_as_png(&image).map_err(|e| e.to_string())?;
        let png = entry.data();
        unsafe {
            CreateIconFromResourceEx(
                png,
                true,
                0x0003_0000,
                width as i32,
                height as i32,
                LR_DEFAULTCOLOR,
            )
            .map_err(|e| e.to_string())
        }
    }

    pub fn apply_big_icon(window: &WebviewWindow, rgba: Vec<u8>, width: u32, height: u32) {
        let Ok(raw_hwnd) = window.hwnd() else {
            return;
        };
        let Ok(hicon) = create_hicon_from_rgba(rgba, width, height) else {
            return;
        };
        let hwnd = HWND(raw_hwnd.0);
        unsafe {
            let _ = SendMessageW(
                hwnd,
                WM_SETICON,
                Some(WPARAM(ICON_BIG as usize)),
                Some(LPARAM(hicon.0 as isize)),
            );
        }
        if let Ok(mut prev_guard) = LAST_BIG_ICON.lock() {
            if let Some(old_raw) = prev_guard.replace(hicon.0 as isize)
                && old_raw != 0
                && old_raw != hicon.0 as isize
            {
                unsafe {
                    let _ = DestroyIcon(HICON(old_raw as *mut _));
                }
            }
        }
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn apply_desktop_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    style: DesktopIconStyle,
    light: bool,
    accent_color: Option<String>,
) -> Result<(), String> {
    let desktop = app.path().desktop_dir().map_err(|e| e.to_string())?;
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let accent = accent_color.unwrap_or_else(|| state.core.get_settings().appearance.accent_color);
    let (name, bytes) = compose_ico_bytes(style, light, &accent)?;
    tokio::task::spawn_blocking(move || {
        let icon = data.join("desktop-icons").join(name);
        aether_core::storage::atomic::write_bytes_atomic(&icon, &bytes, false)
            .map_err(|e| e.to_string())?;
        shortcut::save(&desktop, &exe, &icon).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod shortcut {
    use std::{ffi::OsString, fs, os::windows::ffi::OsStringExt, path::Path};
    use windows::{
        Win32::{
            System::Com::{
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
                CoUninitialize, IPersistFile, STGM_READ,
            },
            UI::Shell::{
                IShellLinkW, SHCNE_CREATE, SHCNE_UPDATEITEM, SHCNF_PATHW, SHChangeNotify,
                SLGP_RAWPATH, ShellLink,
            },
        },
        core::{HSTRING, Interface},
    };

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }

    pub fn save(desktop: &Path, exe: &Path, icon: &Path) -> Result<(), Box<dyn std::error::Error>> {
        let dest = desktop.join("Termvale.lnk");
        let replace = match fs::symlink_metadata(&dest) {
            Ok(m) if m.is_file() => true,
            Ok(_) => return Err("SHORTCUT_CONFLICT".into()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => false,
            Err(err) => return Err(err.into()),
        };
        let temp = tempfile::Builder::new()
            .suffix(".lnk")
            .tempfile_in(desktop)?
            .into_temp_path();
        let path = HSTRING::from(dest.as_path());
        // All shell interfaces are created and released in the same COM apartment.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let _apartment = Apartment;
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let file: IPersistFile = link.cast()?;
            if replace {
                file.Load(&path, STGM_READ)
                    .map_err(|_| "SHORTCUT_CONFLICT")?;
                let mut buf = vec![0u16; 32768];
                link.GetPath(&mut buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)?;
                let end = buf.iter().position(|&v| v == 0).unwrap_or(buf.len());
                let target = OsString::from_wide(&buf[..end]);
                if Path::new(&target) != exe {
                    return Err("SHORTCUT_CONFLICT".into());
                }
            } else {
                link.SetPath(&HSTRING::from(exe))?;
                if let Some(dir) = exe.parent() {
                    link.SetWorkingDirectory(&HSTRING::from(dir))?;
                }
            }
            link.SetIconLocation(&HSTRING::from(icon), 0)?;
            file.Save(&HSTRING::from(temp.to_path_buf().as_path()), false)?;
            if replace {
                temp.persist(&dest)?;
            } else {
                temp.persist_noclobber(&dest)?;
            }
            SHChangeNotify(
                if replace {
                    SHCNE_UPDATEITEM
                } else {
                    SHCNE_CREATE
                },
                SHCNF_PATHW,
                Some(path.as_ptr().cast()),
                None,
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_frames_decode_and_have_visible_pixels() {
        use DesktopIconStyle::*;
        for style in [Classic, Prism, Pixel, Layers, Mono] {
            for light in [false, true] {
                let (_, bytes) = asset(style, light);
                let dir = ico::IconDir::read(Cursor::new(bytes)).unwrap();
                assert_eq!(dir.entries().len(), 10);
                for frame in dir.entries() {
                    let image = frame.decode().unwrap();
                    assert!(image.rgba_data().chunks_exact(4).any(|p| p[3] == 255));
                }
            }
        }
    }

    #[test]
    fn composed_accent_icons_differ_for_chromatic_styles_and_stay_neutral_for_mono() {
        use DesktopIconStyle::*;
        for style in [Classic, Prism, Pixel, Layers] {
            for light in [false, true] {
                let (name_a, bytes_a) = compose_ico_bytes(style, light, "#6c72ff").unwrap();
                let (name_b, bytes_b) = compose_ico_bytes(style, light, "#fbbf24").unwrap();
                assert_ne!(name_a, name_b);
                assert_ne!(bytes_a, bytes_b);
                let dir_b = ico::IconDir::read(Cursor::new(&bytes_b)).unwrap();
                assert_eq!(dir_b.entries().len(), 10);
                for frame in dir_b.entries() {
                    assert!(frame.decode().unwrap().rgba_data().chunks_exact(4).any(|p| p[3] == 255));
                }
            }
        }
        let (mono_a, mono_bytes_a) = compose_ico_bytes(Mono, false, "#6c72ff").unwrap();
        let (mono_b, mono_bytes_b) = compose_ico_bytes(Mono, false, "#fbbf24").unwrap();
        assert_eq!(mono_a, mono_b);
        assert_eq!(mono_bytes_a, mono_bytes_b);
    }

    #[test]
    fn curated_accents_map_between_dark_and_light_and_clamp_low_contrast() {
        assert_eq!(resolve_accent_for_icon_tone("#6c72ff", true).0, "#4f46e5");
        assert_eq!(resolve_accent_for_icon_tone("#4f46e5", false).0, "#6c72ff");
        // Pure black on dark icon gets lifted cleanly; pure white on light icon gets darkened cleanly
        assert_ne!(resolve_accent_for_icon_tone("#000000", false).0, "#000000");
        assert_ne!(resolve_accent_for_icon_tone("#ffffff", true).0, "#ffffff");
    }

    #[cfg(windows)]
    #[test]
    fn creates_and_destroys_win32_big_icon_from_composed_frame() {
        let (_, accent_rgb) = resolve_accent_for_icon_tone("#34d399", true);
        let (rgba, w, h) = compose_frame_rgba(DesktopIconStyle::Classic, true, accent_rgb, 48).unwrap();
        let hicon = win_taskbar::create_hicon_from_rgba(rgba, w, h).unwrap();
        assert!(!hicon.is_invalid());
        unsafe {
            windows::Win32::UI::WindowsAndMessaging::DestroyIcon(hicon).unwrap();
        }
    }

    #[cfg(windows)]
    #[test]
    fn updates_only_a_shortcut_to_the_same_executable() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let exe = std::env::current_exe().unwrap();
        let path = dir.join("Termvale.lnk");
        let first = dir.join("first.ico");
        let second = dir.join("second.ico");
        std::fs::write(&first, asset(DesktopIconStyle::Classic, false).1).unwrap();
        std::fs::write(&second, asset(DesktopIconStyle::Pixel, true).1).unwrap();
        shortcut::save(dir, &exe, &first).unwrap();
        let before = std::fs::read(&path).unwrap();
        shortcut::save(dir, &exe, &second).unwrap();
        let after = std::fs::read(&path).unwrap();
        assert_ne!(before, after);
        assert!(shortcut::save(dir, &dir.join("unrelated.exe"), &first).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), after);
    }
}
