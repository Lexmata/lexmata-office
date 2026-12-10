mod commands;
mod merger;
mod poller;
mod sources;
mod tray;

use tauri::State;

use merger::Snapshot;
use poller::OfficeState;

/// Health check used by the frontend to confirm the backend is reachable.
#[tauri::command]
fn ping() -> &'static str {
    "pong"
}

/// Every current worker, plus the delta sequence number it reflects.
#[tauri::command]
fn snapshot(state: State<'_, OfficeState>) -> Snapshot {
    state.snapshot()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(OfficeState::default())
        .setup(|app| {
            tray::create(app.handle())?;
            poller::spawn(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ping,
            snapshot,
            commands::read_worker,
            commands::focus_worker,
            commands::prompt_worker,
            tray::set_attention,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lexmata Office");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ping_answers_pong() {
        assert_eq!(ping(), "pong");
    }
}
