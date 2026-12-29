use std::path::Path;
use windows::Win32::{
    System::{
        DataExchange::{
            CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        },
        Ole::CF_HDROP,
    },
    UI::Shell::{DragQueryFileW, HDROP},
};

struct ClipboardGuard;

impl Drop for ClipboardGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseClipboard();
        }
    }
}

// CF_HDROP belongs to the clipboard. Copy only the paths while it is open.
fn read_paths(drop: HDROP) -> Result<Vec<String>, String> {
    let count = unsafe { DragQueryFileW(drop, u32::MAX, None) };
    if count > 10_000 {
        return Err("Too many clipboard items (max 10000)".into());
    }
    let mut paths = Vec::with_capacity(count as usize);
    for index in 0..count {
        let len = unsafe { DragQueryFileW(drop, index, None) };
        if !(1..=32767).contains(&len) {
            return Err("Invalid clipboard path length".into());
        }
        let mut buf = vec![0u16; len as usize + 1];
        let copied = unsafe { DragQueryFileW(drop, index, Some(&mut buf)) };
        if copied != len {
            return Err("Could not read clipboard file".into());
        }
        let path = String::from_utf16(&buf[..len as usize]).map_err(|e| e.to_string())?;
        if Path::new(&path).is_absolute() && Path::new(&path).file_name().is_some() {
            paths.push(path);
        }
    }
    Ok(paths)
}

#[tauri::command]
pub async fn clipboard_files() -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(|| {
        let format = u32::from(CF_HDROP.0);
        unsafe { OpenClipboard(None) }.map_err(|e| e.to_string())?;
        let _guard = ClipboardGuard;
        if unsafe { IsClipboardFormatAvailable(format) }.is_err() {
            return Ok(Vec::new());
        }
        let handle = unsafe { GetClipboardData(format) }.map_err(|e| e.to_string())?;
        read_paths(HDROP(handle.0))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::{
        Foundation::GlobalFree,
        System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock},
        UI::Shell::DROPFILES,
    };

    #[test]
    fn reads_unicode_files_and_skips_roots_without_touching_system_clipboard() {
        let names = "C:\\one two.txt\0D:\\\u{6587}\u{4ef6}\0C:\\\0relative\0\0";
        let payload: Vec<u16> = names.encode_utf16().collect();
        let offset = size_of::<DROPFILES>();
        unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE, offset + payload.len() * 2).unwrap();
            let start = GlobalLock(memory);
            assert!(!start.is_null());
            start.cast::<DROPFILES>().write(DROPFILES {
                pFiles: offset as u32,
                fWide: true.into(),
                ..Default::default()
            });
            start
                .byte_add(offset)
                .cast::<u16>()
                .copy_from_nonoverlapping(payload.as_ptr(), payload.len());
            let _ = GlobalUnlock(memory);
            let result = read_paths(HDROP(memory.0));
            let _ = GlobalFree(Some(memory));
            assert_eq!(result.unwrap(), ["C:\\one two.txt", "D:\\\u{6587}\u{4ef6}"]);
        }
    }
}
