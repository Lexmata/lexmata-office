//! The tray icon: shows how many workers need input, and brings the office back.

use std::sync::Arc;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, Wry};

const TRAY_ID: &str = "office";
const MAIN_WINDOW: &str = "main";
const MINI_WINDOW: &str = "mini";
const APP_NAME: &str = "Lexmata Office";

/// Menu items whose text changes at runtime.
struct TrayItems {
    attention: MenuItem<Wry>,
    share: CheckMenuItem<Wry>,
}

/// Keeps the tray's sharing checkbox in step when sharing changes elsewhere.
pub fn show_sharing(app: &AppHandle, on: bool) {
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.share.set_checked(on);
    }
}

/// Brings the main window to the front, restoring it if minimised or hidden.
pub fn show_office<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let attention = MenuItem::with_id(app, "attention", attention_text(0), false, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show office", true, None::<&str>)?;
    let mini = MenuItem::with_id(app, "mini", "Mini mode", true, None::<&str>)?;
    let sharing = app.state::<Arc<crate::lan::Lan>>().sharing();
    let share = CheckMenuItem::with_id(
        app,
        "share",
        "Share agents on the network",
        true,
        sharing,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&attention, &separator, &show, &mini, &share, &quit])?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(APP_NAME)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_office(app),
            "mini" => {
                if let Err(err) = toggle_mini_window(app) {
                    eprintln!("[office] mini mode failed: {err}");
                }
            }
            "share" => {
                let lan = app.state::<Arc<crate::lan::Lan>>();
                lan.set_sharing(!lan.sharing());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_office(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    app.manage(TrayItems { attention, share });
    Ok(())
}

/// Opens the mini office (a small, frameless, always-on-top window showing
/// only busy pods), or closes it if it is already open.
pub fn toggle_mini_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(MINI_WINDOW) {
        return window.close();
    }
    WebviewWindowBuilder::new(app, MINI_WINDOW, WebviewUrl::App("index.html#/mini".into()))
        .title("Lexmata Office (mini)")
        .inner_size(380.0, 300.0)
        .min_inner_size(220.0, 180.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .build()?;
    Ok(())
}

/// Toggles mini mode from the frontend.
#[tauri::command]
pub fn toggle_mini(app: AppHandle) -> Result<(), String> {
    toggle_mini_window(&app).map_err(|e| e.to_string())
}

fn attention_text(count: u32) -> String {
    match count {
        0 => "Nobody needs you".to_owned(),
        1 => "1 worker needs input".to_owned(),
        n => format!("{n} workers need input"),
    }
}

/// Window title carrying the attention count, so it shows on the taskbar too.
fn window_title(count: u32) -> String {
    if count == 0 {
        APP_NAME.to_owned()
    } else {
        format!("({count}) {APP_NAME}")
    }
}

/// Called by the frontend whenever the number of workers needing input changes.
#[tauri::command]
pub fn set_attention(app: AppHandle, count: u32) -> Result<(), String> {
    let text = attention_text(count);
    if let Some(items) = app.try_state::<TrayItems>() {
        items.attention.set_text(&text).map_err(|e| e.to_string())?;
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tooltip = if count == 0 {
            APP_NAME.to_owned()
        } else {
            format!("{APP_NAME}: {text}")
        };
        tray.set_tooltip(Some(&tooltip))
            .map_err(|e| e.to_string())?;
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        window
            .set_title(&window_title(count))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_the_attention_count() {
        assert_eq!(attention_text(0), "Nobody needs you");
        assert_eq!(attention_text(1), "1 worker needs input");
        assert_eq!(attention_text(3), "3 workers need input");
        assert_eq!(window_title(0), "Lexmata Office");
        assert_eq!(window_title(2), "(2) Lexmata Office");
    }
}
