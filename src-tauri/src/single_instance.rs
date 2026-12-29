#[cfg(windows)]
mod win {
    use std::path::Path;
    use std::time::Duration;
    use tauri::WebviewWindow;
    use windows::{
        Win32::{
            Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, HWND, LPARAM},
            System::Threading::{
                CreateMutexW, GetCurrentProcessId, OpenProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW, ReleaseMutex,
            },
            UI::WindowsAndMessaging::{
                AllowSetForegroundWindow, BringWindowToTop, EnumWindows, GetPropW,
                GetWindowThreadProcessId, IsIconic, IsWindowVisible, SW_RESTORE, SW_SHOW,
                SetForegroundWindow, SetPropW, ShowWindowAsync,
            },
        },
        core::{BOOL, PWSTR, w},
    };

    const MUTEX_NAME: windows::core::PCWSTR = w!("Local\\Termvale.SingleInstance.dev.aetherterm.app");
    const WINDOW_PROP: windows::core::PCWSTR = w!("TERMVALE_SINGLE_INSTANCE_MAIN");

    pub struct InstanceGuard {
        handle: HANDLE,
    }

    impl Drop for InstanceGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = ReleaseMutex(self.handle);
                let _ = CloseHandle(self.handle);
            }
        }
    }

    pub fn mark_main_window(window: &WebviewWindow) {
        if let Ok(raw) = window.hwnd() {
            let hwnd = HWND(raw.0);
            unsafe {
                let _ = SetPropW(hwnd, WINDOW_PROP, Some(HANDLE(1usize as *mut _)));
            }
        }
    }

    fn exe_matches_current(pid: u32, current_exe: &Path) -> bool {
        let Ok(proc_handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) })
        else {
            return false;
        };
        let mut buf = [0u16; 32768];
        let mut len = buf.len() as u32;
        let ok = unsafe {
            QueryFullProcessImageNameW(proc_handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len)
                .is_ok()
        };
        unsafe {
            let _ = CloseHandle(proc_handle);
        }
        if !ok || len == 0 {
            return false;
        }
        let path_str = String::from_utf16_lossy(&buf[..len as usize]);
        let found = Path::new(&path_str);
        found == current_exe
            || found
                .file_name()
                .zip(current_exe.file_name())
                .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
    }

    fn find_existing_window(allow_exe_fallback: bool) -> Option<HWND> {
        struct SearchCtx<'a> {
            self_pid: u32,
            allow_exe_fallback: bool,
            current_exe: Option<&'a Path>,
            prop_match: Option<HWND>,
            exe_match: Option<HWND>,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = unsafe { &mut *(lparam.0 as *mut SearchCtx<'_>) };
            let mut pid = 0u32;
            unsafe {
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
            }
            if pid == 0 || pid == ctx.self_pid {
                return BOOL(1);
            }

            let has_prop = unsafe { !GetPropW(hwnd, WINDOW_PROP).is_invalid() };
            if has_prop {
                ctx.prop_match = Some(hwnd);
                return BOOL(0);
            }

            if ctx.allow_exe_fallback
                && ctx.exe_match.is_none()
                && unsafe { IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() }
                && let Some(cur) = ctx.current_exe
                && exe_matches_current(pid, cur)
            {
                ctx.exe_match = Some(hwnd);
            }

            BOOL(1)
        }

        let current_exe = std::env::current_exe().ok();
        let mut ctx = SearchCtx {
            self_pid: unsafe { GetCurrentProcessId() },
            allow_exe_fallback,
            current_exe: current_exe.as_deref(),
            prop_match: None,
            exe_match: None,
        };
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM((&mut ctx as *mut SearchCtx<'_>) as isize));
        }
        ctx.prop_match.or(ctx.exe_match)
    }

    fn focus_existing_window() {
        for attempt in 0..12 {
            let allow_fallback = attempt == 11;
            if let Some(hwnd) = find_existing_window(allow_fallback) {
                let mut pid = 0u32;
                unsafe {
                    GetWindowThreadProcessId(hwnd, Some(&mut pid));
                    if pid != 0 {
                        let _ = AllowSetForegroundWindow(pid);
                    }
                    if IsIconic(hwnd).as_bool() {
                        let _ = ShowWindowAsync(hwnd, SW_RESTORE);
                    } else {
                        let _ = ShowWindowAsync(hwnd, SW_SHOW);
                    }
                    let _ = BringWindowToTop(hwnd);
                    let _ = SetForegroundWindow(hwnd);
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(45));
        }
    }

    pub fn acquire_or_focus() -> Option<InstanceGuard> {
        let Ok(handle) = (unsafe { CreateMutexW(None, true, MUTEX_NAME) }) else {
            return None;
        };
        let already_exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        if already_exists {
            unsafe {
                let _ = CloseHandle(handle);
            }
            focus_existing_window();
            return None;
        }
        Some(InstanceGuard { handle })
    }
}

#[cfg(windows)]
pub use win::{acquire_or_focus, mark_main_window};

#[cfg(not(windows))]
pub struct InstanceGuard;

#[cfg(not(windows))]
pub fn acquire_or_focus() -> Option<InstanceGuard> {
    Some(InstanceGuard)
}

#[cfg(not(windows))]
pub fn mark_main_window(_window: &tauri::WebviewWindow) {}
