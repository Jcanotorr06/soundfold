// PROTOTYPE, throwaway.
#![windows_subsystem = "windows"]
use tauri::{menu::{Menu, MenuItem}, tray::{TrayIconBuilder, TrayIconEvent}, AppHandle, Manager, WebviewWindow, WindowEvent};

#[tauri::command]
fn hide(window: WebviewWindow) { let _ = window.hide(); }
#[tauri::command]
fn show(window: WebviewWindow) { let _ = window.show(); }
#[tauri::command]
fn quit(app: AppHandle) { app.exit(0); }

fn reveal(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.set_focus(); }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![hide, show, quit])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event { api.prevent_close(); let _ = window.hide(); }
        })
        .setup(|app| {
            let open = MenuItem::with_id(app, "show", "Show", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Shell Test Tauri")
                .menu(&Menu::with_items(app, &[&open, &exit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| if e.id() == "quit" { app.exit(0) } else { reveal(app) })
                .on_tray_icon_event(|tray, e| if let TrayIconEvent::Click { .. } = e { reveal(tray.app_handle()) })
                .build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri");
}
