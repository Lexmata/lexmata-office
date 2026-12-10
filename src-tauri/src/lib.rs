mod commands;
mod dna_store;
mod lan;
mod merger;
mod poller;
mod sources;
mod tray;

use tauri::{Manager, State};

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
            let dna_path = app.path().app_data_dir()?.join("dna.json");
            app.manage(dna_store::DnaStore::open(dna_path));
            lan::spawn(app.handle())?;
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
            tray::toggle_mini,
            dna_store::load_dna,
            dna_store::save_dna,
            lan::lan_status,
            lan::set_lan_sharing,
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
