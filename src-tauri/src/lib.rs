mod commands;
mod single_instance;
mod state;

use aether_core::AppCore;
use state::AppState;
use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let Some(_instance_guard) = single_instance::acquire_or_focus() else {
        return;
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(windows)]
            if let Some(main) = app.get_webview_window("main") {
                single_instance::mark_main_window(&main);
                main.with_webview(|webview| {
                    // SAFETY: with_webview runs on the UI thread owning the WebView2 controller.
                    let result = unsafe {
                        webview
                            .controller()
                            .CoreWebView2()
                            .and_then(|view| view.Settings())
                            .and_then(|settings| settings.SetAreDefaultContextMenusEnabled(false))
                    };
                    if let Err(error) = result {
                        eprintln!("Could not disable WebView2 menus: {error}");
                    }
                })?;
            }

            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| AppCore::default_data_dir());

            let core = Arc::new(
                AppCore::init(data_dir).map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?,
            );

            // Grant scoped asset access ONLY to the configured wallpaper image file (never `**`).
            let appearance = core.get_settings().appearance;
            commands::settings::allow_wallpaper_asset(
                app.handle(),
                appearance.background_image_path.as_deref(),
            );
            #[cfg(desktop)]
            commands::icons::apply_window_icon(app.handle(), &appearance);

            // Stream new structured logs to the WebView in real time.
            let handle_for_logs = app.handle().clone();
            core.logger.set_listener(Arc::new(move |entry| {
                let _ = handle_for_logs.emit("aether-log", entry);
            }));

            app.manage(AppState { core });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Hosts & Known Hosts
            commands::hosts::hosts_list,
            commands::hosts::hosts_upsert,
            commands::hosts::hosts_delete,
            commands::hosts::hosts_import_ssh_config,
            commands::hosts::hosts_preview_import_paths,
            commands::hosts::hosts_preview_import_text,
            commands::hosts::hosts_commit_import,
            commands::hosts::known_hosts_list,
            commands::hosts::known_hosts_forget,
            // Keys
            commands::keys::keys_list,
            commands::keys::keys_discover_local,
            commands::keys::keys_generate,
            commands::keys::keys_import,
            commands::keys::keys_import_file,
            commands::keys::keys_update,
            commands::keys::keys_delete,
            // Snippets
            commands::snippets::snippets_list,
            commands::snippets::snippets_upsert,
            commands::snippets::snippets_delete,
            // SSH & Port Forwarding Tunnels
            commands::ssh::ssh_connect,
            commands::ssh::ssh_write,
            commands::ssh::ssh_resize,
            commands::ssh::ssh_disconnect,
            commands::ssh::ssh_list_sessions,
            commands::ssh::tunnels_start,
            commands::ssh::tunnels_list,
            commands::ssh::tunnels_stop,
            // Local FS + SFTP
            #[cfg(windows)]
            commands::clipboard::clipboard_files,
            commands::sftp::local_list_dir,
            commands::sftp::sftp_list_dir,
            commands::sftp::sftp_mkdir,
            commands::sftp::sftp_rename,
            commands::sftp::sftp_delete,
            commands::sftp::sftp_chmod,
            commands::sftp::sftp_read_text,
            commands::sftp::sftp_write_text,
            commands::sftp::sftp_upload,
            commands::sftp::sftp_download,
            commands::sftp::sftp_cancel_transfer,
            // Settings, Vault Backup & Transcript Save
            commands::settings::settings_get,
            commands::settings::settings_save,
            commands::settings::settings_reset,
            #[cfg(windows)]
            commands::icons::apply_desktop_shortcut,
            commands::settings::vault_export_backup,
            commands::settings::vault_import_backup,
            commands::settings::vault_export_backup_blob,
            commands::settings::vault_import_backup_blob,
            commands::settings::save_text_file,
            // Monitor & Processes
            commands::monitor::monitor_snapshot,
            commands::monitor::monitor_detect_host_os,
            commands::monitor::monitor_kill_process,
            // Logs
            commands::logs::logs_list,
            commands::logs::logs_clear,
            commands::logs::logs_export,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Termvale");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event
            && let Some(state) = app_handle.try_state::<AppState>()
        {
            let core = state.core.clone();
            tauri::async_runtime::block_on(async move {
                let _ = tokio::time::timeout(Duration::from_secs(2), core.shutdown()).await;
            });
        }
    });
}
