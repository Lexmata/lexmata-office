//! Persisted appearance overrides from the customiser, kept as JSON in the
//! app data dir. The frontend owns the DNA shape; the backend only stores it,
//! keyed by the appearance seed (`<kind>|<repo path>`), so the same repo keeps
//! the same look across panes and restarts.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;
use tauri::State;

pub type DnaMap = BTreeMap<String, Value>;

pub struct DnaStore {
    path: PathBuf,
    map: Mutex<DnaMap>,
}

/// Keys and values have sane limits, so a bad caller can't bloat the file.
const MAX_KEY: usize = 1024;
const MAX_VALUE: usize = 16 * 1024;

impl DnaStore {
    /// Opens the store at `path`, starting empty if the file is missing or unreadable.
    pub fn open(path: PathBuf) -> Self {
        let map = fs::read_to_string(&path)
            .ok()
            .and_then(|text| match serde_json::from_str::<DnaMap>(&text) {
                Ok(map) => Some(map),
                Err(err) => {
                    eprintln!("[office] ignoring unreadable {}: {err}", path.display());
                    None
                }
            })
            .unwrap_or_default();
        Self {
            path,
            map: Mutex::new(map),
        }
    }

    pub fn all(&self) -> DnaMap {
        self.map.lock().unwrap().clone()
    }

    /// Sets (or with `None`, clears) one override and writes the file.
    pub fn set(&self, key: String, dna: Option<Value>) -> anyhow::Result<()> {
        anyhow::ensure!(
            !key.is_empty() && key.len() <= MAX_KEY,
            "invalid appearance key"
        );
        if let Some(value) = &dna {
            anyhow::ensure!(value.is_object(), "appearance must be an object");
            anyhow::ensure!(
                value.to_string().len() <= MAX_VALUE,
                "appearance is too large"
            );
        }
        let mut map = self.map.lock().unwrap();
        match dna {
            Some(value) => map.insert(key, value),
            None => map.remove(&key),
        };
        write_atomic(&self.path, &serde_json::to_string_pretty(&*map)?)
    }
}

/// Writes via a temporary file and a rename, so a crash never leaves half a file.
fn write_atomic(path: &Path, text: &str) -> anyhow::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

/// Every saved appearance override.
#[tauri::command]
pub fn load_dna(store: State<'_, DnaStore>) -> DnaMap {
    store.all()
}

/// Saves one appearance override, or removes it when `dna` is null.
#[tauri::command]
pub fn save_dna(store: State<'_, DnaStore>, key: String, dna: Option<Value>) -> Result<(), String> {
    store.set(key, dna).map_err(|e| format!("{e:#}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_path(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("lexmata-dna-{name}-{}-{nanos}", std::process::id()));
        dir.join("dna.json")
    }

    #[test]
    fn round_trips_through_the_file() {
        let path = temp_path("roundtrip");
        let store = DnaStore::open(path.clone());
        assert!(store.all().is_empty());
        store
            .set("claude|/repo".into(), Some(json!({"skin": "#ffe3cc"})))
            .unwrap();
        store
            .set("kiro|/repo".into(), Some(json!({"skin": "#94603f"})))
            .unwrap();
        store.set("kiro|/repo".into(), None).unwrap();

        let reopened = DnaStore::open(path.clone());
        let all = reopened.all();
        assert_eq!(all.len(), 1);
        assert_eq!(all["claude|/repo"], json!({"skin": "#ffe3cc"}));
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn starts_empty_on_a_corrupt_file() {
        let path = temp_path("corrupt");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{not json").unwrap();
        assert!(DnaStore::open(path.clone()).all().is_empty());
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn rejects_bad_input() {
        let store = DnaStore::open(temp_path("bad"));
        assert!(store.set(String::new(), Some(json!({}))).is_err());
        assert!(store.set("k".into(), Some(json!("not an object"))).is_err());
        let huge = json!({ "x": "y".repeat(MAX_VALUE) });
        assert!(store.set("k".into(), Some(huge)).is_err());
    }
}
