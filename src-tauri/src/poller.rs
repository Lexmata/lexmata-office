//! Background loop: poll every source on every host, merge, emit deltas.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager};
use tokio::task::JoinSet;

use crate::lan::Lan;
use crate::merger::{Merger, Snapshot};
use crate::sources::claude::ClaudeSource;
use crate::sources::fake::FakeSource;
use crate::sources::herdr::HerdrSource;
use crate::sources::host::{self, Host};
use crate::sources::kiro::KiroSource;
use crate::sources::{Observation, Source};

pub const DELTA_EVENT: &str = "office://delta";

const POLL_EVERY: Duration = Duration::from_secs(1);
const REDISCOVER_EVERY: Duration = Duration::from_secs(60);
/// A host whose polls keep failing keeps its last workers this long, then loses them.
const STALE_AFTER: Duration = Duration::from_secs(30);

/// Shared with Tauri commands.
#[derive(Default)]
pub struct OfficeState {
    merger: Mutex<Merger>,
}

impl OfficeState {
    pub fn snapshot(&self) -> Snapshot {
        self.merger.lock().unwrap().snapshot()
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sources() -> Vec<Arc<dyn Source>> {
    if std::env::var("OFFICE_FAKE").is_ok_and(|v| v == "1") {
        eprintln!("[office] OFFICE_FAKE=1: showing fake workers");
        vec![Arc::new(FakeSource)]
    } else {
        vec![
            Arc::new(HerdrSource::new()),
            Arc::new(KiroSource::new()),
            Arc::new(ClaudeSource::new()),
        ]
    }
}

/// Starts the poll loop on Tauri's async runtime.
pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(run(app));
}

async fn run(app: AppHandle) {
    let sources = sources();
    let mut hosts = host::discover().await;
    let mut discovered_at = Instant::now();
    eprintln!(
        "[office] watching hosts: {}",
        hosts.iter().map(Host::id).collect::<Vec<_>>().join(", ")
    );

    // Last good result per (source, host), so one failed poll does not empty the office.
    let mut last_ok: HashMap<(&'static str, Host), (Instant, Vec<Observation>)> = HashMap::new();
    let mut last_err: HashMap<(&'static str, Host), String> = HashMap::new();

    let mut ticker = tokio::time::interval(POLL_EVERY);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        ticker.tick().await;

        if discovered_at.elapsed() >= REDISCOVER_EVERY {
            hosts = host::discover().await;
            discovered_at = Instant::now();
            last_ok.retain(|(_, h), _| hosts.contains(h));
        }

        let mut polls = JoinSet::new();
        for source in &sources {
            for host in &hosts {
                let source = Arc::clone(source);
                let host = host.clone();
                polls.spawn(async move {
                    let result = source.poll(&host).await;
                    (source.name(), host, result)
                });
            }
        }

        while let Some(joined) = polls.join_next().await {
            let Ok((name, host, result)) = joined else {
                continue;
            };
            let key = (name, host);
            match result {
                Ok(observations) => {
                    if last_err.remove(&key).is_some() {
                        eprintln!("[office] {} on {} recovered", key.0, key.1);
                    }
                    last_ok.insert(key, (Instant::now(), observations));
                }
                Err(err) => {
                    let message = format!("{err:#}");
                    if last_err.get(&key) != Some(&message) {
                        eprintln!("[office] {} on {}: {message}", key.0, key.1);
                        last_err.insert(key, message);
                    }
                }
            }
        }

        let mut observations: Vec<Observation> = last_ok
            .values()
            .filter(|(at, _)| at.elapsed() < STALE_AFTER)
            .flat_map(|(_, obs)| obs.iter().cloned())
            .collect();
        observations.extend(app.state::<Arc<Lan>>().remote_observations());

        let state = app.state::<OfficeState>();
        let delta = state.merger.lock().unwrap().update(observations, now_ms());
        if !delta.is_empty()
            && let Err(err) = app.emit(DELTA_EVENT, &delta)
        {
            eprintln!("[office] could not emit delta: {err}");
        }
    }
}
