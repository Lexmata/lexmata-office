//! Reads Kiro CLI sessions from `~/.kiro`, on each host.
//!
//! Layout (kiro-cli, data model v1):
//!
//! - `session-leases/<session>.lease`: JSON `{"pid", "parentPid", "hostId",
//!   "acquiredAt", "clientName", ...}`. A lease whose pid is still a Kiro
//!   process means the session is live; leases of exited sessions linger.
//! - `session-index/<workspace>.jsonl`: lines `{"op":"add","sessionPath":
//!   "<workspace>/<session>","at":<ms>}` mapping sessions to their directory.
//! - `sessions/<workspace>/<session>/session.json`: `title`, `workspacePaths`
//!   (the cwd), `status` (`idle`, `failed`, ...).
//! - `sessions/<workspace>/<session>/messages.jsonl`: the event log; each line
//!   is `{"id","timestamp","payload":{"type":...}}`.
//! - `sessions/cli/<session>.history`: the prompts typed, one per line. Its
//!   mtime, with the event log's, is the activity heartbeat.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::Deserialize;

use super::host::{Host, RepoCache};
use super::procs::{self, ProcTable};
use super::tail::{TAIL_BYTES, Tail, WIDE_TAIL_BYTES};
use super::{AgentKind, BoxFuture, Observation, Source, SourceKind, WorkerStatus};

/// A write this recent means the session is busy, when its log says nothing.
const RECENT: Duration = Duration::from_secs(30);
/// A finished turn shows as Done for this long, then as Idle.
const DONE_FOR: Duration = Duration::from_secs(10 * 60);
/// How long the session index is trusted before it is read again.
const INDEX_TTL: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lease {
    pub pid: u32,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionJson {
    title: Option<String>,
    #[serde(default)]
    workspace_paths: Vec<String>,
    #[serde(default)]
    root_paths: Vec<String>,
    status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IndexLine {
    op: String,
    session_path: String,
}

#[derive(Debug, Deserialize)]
struct MessageLine {
    payload: Payload,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Payload {
    #[serde(rename = "type")]
    kind: String,
    stop_reason: Option<String>,
    category: Option<String>,
}

/// Where a session's turn stands, according to its event log.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Phase {
    /// No telling events read yet.
    #[default]
    Unknown,
    /// A turn is in progress: prompt, reasoning, tool calls.
    Working,
    /// Waiting on the user to approve a tool or answer a question.
    Asking,
    /// The last turn finished normally.
    Ended,
    /// The last turn ended in an error.
    Failed,
    /// The turn stopped without finishing (cancelled or paused).
    Stopped,
}

/// What the event log has told us so far.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Progress {
    pub phase: Phase,
    /// Turns finished in the part of the log that was read.
    pub completions: u64,
}

impl Progress {
    /// Folds in one `messages.jsonl` line. Unknown events change nothing.
    pub fn feed(&mut self, line: &str) {
        let Ok(MessageLine { payload }) = serde_json::from_str::<MessageLine>(line) else {
            return;
        };
        self.phase = match payload.kind.as_str() {
            "user"
            | "turn_start"
            | "tool_call"
            | "tool_result"
            | "assistant"
            | "interaction_resolved"
            | "sub_agent_start"
            | "sub_agent_complete" => Phase::Working,
            "pending_interaction" => Phase::Asking,
            "turn_end" => match payload.stop_reason.as_deref() {
                Some("end_turn") => {
                    if self.phase != Phase::Ended {
                        self.completions += 1;
                    }
                    Phase::Ended
                }
                Some("error") => Phase::Failed,
                _ => Phase::Stopped,
            },
            // Written right after `turn_end`, or when a turn is interrupted.
            "session_event"
                if self.phase == Phase::Working
                    && payload.category.as_deref() == Some("session_pause") =>
            {
                Phase::Stopped
            }
            _ => return,
        };
    }

    /// The worker status, given how long ago the session last wrote anything.
    pub fn status(
        &self,
        quiet_for: Option<Duration>,
        session_status: Option<&str>,
    ) -> WorkerStatus {
        let recent = quiet_for.is_some_and(|q| q < RECENT);
        match self.phase {
            Phase::Working => WorkerStatus::Working,
            Phase::Asking => WorkerStatus::NeedsInput,
            Phase::Failed => WorkerStatus::Error,
            Phase::Ended if quiet_for.is_some_and(|q| q < DONE_FOR) => WorkerStatus::Done,
            Phase::Ended | Phase::Stopped => WorkerStatus::Idle,
            Phase::Unknown if recent => WorkerStatus::Working,
            Phase::Unknown if session_status == Some("failed") => WorkerStatus::Error,
            Phase::Unknown => WorkerStatus::Idle,
        }
    }
}

/// A live Kiro session, before repo lookup.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KiroSession {
    pub id: String,
    pub pid: u32,
    pub cwd: Option<String>,
    pub title: Option<String>,
    pub status: WorkerStatus,
    pub completions: u64,
}

impl KiroSession {
    pub fn observation(&self, host_id: &str, repo: Option<super::RepoInfo>) -> Observation {
        Observation {
            id: format!("kiro:{host_id}:{}", self.id),
            host: host_id.to_owned(),
            kind: AgentKind::Kiro,
            source: SourceKind::Kiro,
            cwd: self.cwd.clone(),
            repo,
            title: self.title.clone(),
            status: self.status,
            completions: self.completions,
            focused: false,
            pid: Some(self.pid),
            office: None,
        }
    }
}

/// What is remembered about one host's `~/.kiro` between polls.
#[derive(Debug, Default)]
pub struct KiroState {
    /// Session id to its directory under `sessions/`.
    index: HashMap<String, String>,
    index_read: Option<Instant>,
    logs: HashMap<String, (Tail, Progress)>,
}

/// Session ids and leases in `session-leases/`.
pub fn read_leases(kiro: &Path) -> Vec<(String, Lease)> {
    let Ok(entries) = std::fs::read_dir(kiro.join("session-leases")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension()? != "lease" {
                return None;
            }
            let id = path.file_stem()?.to_str()?.to_owned();
            let lease = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
            Some((id, lease))
        })
        .collect()
}

/// Maps session ids to their `sessions/` subdirectory, from `session-index/`.
fn read_index(kiro: &Path) -> HashMap<String, String> {
    let mut index = HashMap::new();
    let Ok(entries) = std::fs::read_dir(kiro.join("session-index")) else {
        return index;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().is_none_or(|e| e != "jsonl") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        for line in text.lines() {
            let Ok(line) = serde_json::from_str::<IndexLine>(line) else {
                continue;
            };
            let Some(id) = line.session_path.rsplit('/').next() else {
                continue;
            };
            match line.op.as_str() {
                "add" => index.insert(id.to_owned(), line.session_path.clone()),
                "remove" | "delete" => index.remove(id),
                _ => None,
            };
        }
    }
    index
}

fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

impl KiroState {
    /// The directory of session `id`, re-reading the index if it is stale or
    /// does not know the session yet.
    fn session_dir(&mut self, kiro: &Path, id: &str) -> Option<PathBuf> {
        let stale = self.index_read.is_none_or(|at| at.elapsed() >= INDEX_TTL);
        if stale || !self.index.contains_key(id) {
            // A just-created session may not be indexed yet: retry soon, not at once.
            let recently = self
                .index_read
                .is_some_and(|at| at.elapsed() < Duration::from_secs(2));
            if stale || !recently {
                self.index = read_index(kiro);
                self.index_read = Some(Instant::now());
            }
        }
        let rel = self.index.get(id)?;
        Some(
            kiro.join("sessions")
                .join(rel.replace('/', std::path::MAIN_SEPARATOR_STR)),
        )
    }

    /// Every live session under `kiro` (a `.kiro` directory).
    pub fn scan(
        &mut self,
        kiro: &Path,
        leases: &[(String, Lease)],
        procs: &ProcTable,
        now: SystemTime,
    ) -> Vec<KiroSession> {
        let mut sessions = Vec::new();
        let mut seen = Vec::new();
        for (id, lease) in leases {
            if !procs.get(lease.pid).is_some_and(|p| p.looks_like_kiro()) {
                continue;
            }
            seen.push(id.clone());
            let dir = self.session_dir(kiro, id);
            let meta: SessionJson = dir
                .as_ref()
                .and_then(|d| std::fs::read(d.join("session.json")).ok())
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
                .unwrap_or_default();

            let (tail, progress) = self.logs.entry(id.clone()).or_default();
            if let Some(dir) = &dir {
                let log = dir.join("messages.jsonl");
                let first = tail.modified.is_none();
                match tail.read_new(&log, TAIL_BYTES) {
                    Ok(lines) => {
                        lines.iter().for_each(|l| progress.feed(l));
                        if first && progress.phase == Phase::Unknown {
                            tail.reset();
                            if let Ok(lines) = tail.read_new(&log, WIDE_TAIL_BYTES) {
                                lines.iter().for_each(|l| progress.feed(l));
                            }
                        }
                    }
                    Err(_) => tail.reset(),
                }
            }
            let history = kiro
                .join("sessions")
                .join("cli")
                .join(format!("{id}.history"));
            let heartbeat = [tail.modified, modified(&history)]
                .into_iter()
                .flatten()
                .max();
            let quiet_for = heartbeat.map(|t| now.duration_since(t).unwrap_or_default());

            sessions.push(KiroSession {
                id: id.clone(),
                pid: lease.pid,
                cwd: meta
                    .workspace_paths
                    .first()
                    .or(meta.root_paths.first())
                    .filter(|p| !p.is_empty())
                    .cloned(),
                title: meta.title.filter(|t| !t.trim().is_empty()),
                status: progress.status(quiet_for, meta.status.as_deref()),
                completions: progress.completions,
            });
        }
        self.logs.retain(|id, _| seen.contains(id));
        sessions.sort_by(|a, b| a.id.cmp(&b.id));
        sessions
    }
}

#[derive(Default)]
pub struct KiroSource {
    state: Arc<Mutex<HashMap<Host, KiroState>>>,
    repos: RepoCache,
}

impl KiroSource {
    pub fn new() -> Self {
        Self::default()
    }

    async fn sessions(&self, host: &Host) -> anyhow::Result<Vec<Observation>> {
        let kiro = host.home().await?.join(".kiro");
        let leases = {
            let kiro = kiro.clone();
            tokio::task::spawn_blocking(move || read_leases(&kiro)).await?
        };
        if leases.is_empty() {
            self.state.lock().unwrap().remove(host);
            return Ok(Vec::new());
        }
        let procs = procs::processes(host).await?;
        let sessions = {
            let state = Arc::clone(&self.state);
            let host = host.clone();
            tokio::task::spawn_blocking(move || {
                let mut state = state.lock().unwrap();
                state
                    .entry(host)
                    .or_default()
                    .scan(&kiro, &leases, &procs, SystemTime::now())
            })
            .await?
        };

        let host_id = host.id();
        let mut observations = Vec::with_capacity(sessions.len());
        for session in &sessions {
            let repo = match &session.cwd {
                Some(dir) => self.repos.get(host, dir).await,
                None => None,
            };
            observations.push(session.observation(&host_id, repo));
        }
        Ok(observations)
    }
}

impl Source for KiroSource {
    fn name(&self) -> &'static str {
        "kiro"
    }

    fn poll<'a>(&'a self, host: &'a Host) -> BoxFuture<'a, anyhow::Result<Vec<Observation>>> {
        Box::pin(self.sessions(host))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::procs::Proc;

    fn fixture() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/kiro/home/.kiro")
    }

    fn kiro_proc(pid: u32) -> Proc {
        Proc {
            pid,
            name: "kiro-cli".into(),
            args: Some("kiro-cli chat".into()),
            cwd: None,
        }
    }

    /// The newest mtime among the fixture's files, so "now" is relative to
    /// the checkout rather than the wall clock.
    fn newest_mtime(dir: &Path) -> SystemTime {
        let mut newest = SystemTime::UNIX_EPOCH;
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let meta = entry.metadata().unwrap();
            let t = if meta.is_dir() {
                newest_mtime(&entry.path())
            } else {
                meta.modified().unwrap()
            };
            newest = newest.max(t);
        }
        newest
    }

    fn progress(lines: &[&str]) -> Progress {
        let mut p = Progress::default();
        lines.iter().for_each(|l| p.feed(l));
        p
    }

    #[test]
    fn phases_follow_the_event_log() {
        let user = r#"{"id":"1","timestamp":"t","payload":{"type":"user","content":"hi"}}"#;
        let tool = r#"{"id":"2","timestamp":"t","payload":{"type":"tool_call","toolName":"execute_bash","status":"pending"}}"#;
        let ask = r#"{"id":"3","timestamp":"t","payload":{"type":"pending_interaction","interactionType":"tool_approval"}}"#;
        let resolved = r#"{"id":"4","timestamp":"t","payload":{"type":"interaction_resolved","outcome":"selected"}}"#;
        let end =
            r#"{"id":"5","timestamp":"t","payload":{"type":"turn_end","stopReason":"end_turn"}}"#;
        let pause = r#"{"id":"6","timestamp":"t","payload":{"type":"session_event","category":"session_pause"}}"#;
        let meta = r#"{"id":"7","timestamp":"t","payload":{"type":"session_metadata","key":"contextUsage"}}"#;
        let error =
            r#"{"id":"8","timestamp":"t","payload":{"type":"turn_end","stopReason":"error"}}"#;

        assert_eq!(progress(&[user, tool]).phase, Phase::Working);
        assert_eq!(progress(&[user, tool, ask]).phase, Phase::Asking);
        assert_eq!(progress(&[user, tool, ask, resolved]).phase, Phase::Working);
        let done = progress(&[user, end, meta, pause]);
        assert_eq!(done.phase, Phase::Ended, "pause after turn_end keeps Ended");
        assert_eq!(done.completions, 1);
        assert_eq!(progress(&[user, pause]).phase, Phase::Stopped);
        let other = r#"{"id":"9","timestamp":"t","payload":{"type":"session_event","category":"session_resume"}}"#;
        assert_eq!(progress(&[user, other]).phase, Phase::Working);
        assert_eq!(progress(&[user, error]).phase, Phase::Failed);
        assert_eq!(progress(&["not json", meta]).phase, Phase::Unknown);
        assert_eq!(progress(&[user, end, user, end]).completions, 2);
    }

    #[test]
    fn status_from_phase_and_heartbeat() {
        let secs = |s| Some(Duration::from_secs(s));
        let p = |phase| Progress {
            phase,
            completions: 0,
        };
        assert_eq!(
            p(Phase::Working).status(secs(500), None),
            WorkerStatus::Working
        );
        assert_eq!(
            p(Phase::Asking).status(secs(5), None),
            WorkerStatus::NeedsInput
        );
        assert_eq!(p(Phase::Ended).status(secs(60), None), WorkerStatus::Done);
        assert_eq!(p(Phase::Ended).status(secs(3600), None), WorkerStatus::Idle);
        assert_eq!(
            p(Phase::Unknown).status(secs(5), None),
            WorkerStatus::Working
        );
        assert_eq!(
            p(Phase::Unknown).status(secs(300), None),
            WorkerStatus::Idle
        );
        assert_eq!(
            p(Phase::Unknown).status(None, Some("failed")),
            WorkerStatus::Error
        );
    }

    #[test]
    fn reads_leases_and_index() {
        let mut leases = read_leases(&fixture());
        leases.sort_by(|a, b| a.0.cmp(&b.0));
        let ids: Vec<_> = leases.iter().map(|(id, l)| (id.as_str(), l.pid)).collect();
        assert_eq!(
            ids,
            vec![
                ("sess_11111111-aaaa-4aaa-8aaa-000000000001", 1001),
                ("sess_22222222-bbbb-4bbb-8bbb-000000000002", 1002),
                ("sess_33333333-cccc-4ccc-8ccc-000000000003", 1003),
                ("sess_44444444-dddd-4ddd-8ddd-000000000004", 1004),
            ]
        );
        let index = read_index(&fixture());
        assert_eq!(
            index
                .get("sess_11111111-aaaa-4aaa-8aaa-000000000001")
                .map(String::as_str),
            Some("0123456789abcdef/sess_11111111-aaaa-4aaa-8aaa-000000000001")
        );
        assert!(
            !index.contains_key("sess_55555555-eeee-4eee-8eee-000000000005"),
            "removed from the index"
        );
    }

    #[test]
    fn scans_live_sessions_only() {
        let kiro = fixture();
        let leases = read_leases(&kiro);
        // 1003's process is gone and 1004's pid now belongs to something else.
        let mut other = kiro_proc(1004);
        other.name = "bash".into();
        other.args = Some("bash".into());
        let procs = ProcTable::new([kiro_proc(1001), kiro_proc(1002), other]);
        let now = newest_mtime(&kiro) + Duration::from_secs(5);

        let mut state = KiroState::default();
        let sessions = state.scan(&kiro, &leases, &procs, now);
        assert_eq!(sessions.len(), 2);

        let working = &sessions[0];
        assert_eq!(working.pid, 1001);
        assert_eq!(working.cwd.as_deref(), Some("/home/dev/Projects/office"));
        assert_eq!(working.title.as_deref(), Some("Add a settings page"));
        assert_eq!(working.status, WorkerStatus::Working);
        assert_eq!(working.completions, 1);
        let obs = working.observation("wsl:Ubuntu", None);
        assert_eq!(
            obs.id,
            "kiro:wsl:Ubuntu:sess_11111111-aaaa-4aaa-8aaa-000000000001"
        );
        assert_eq!(obs.source, SourceKind::Kiro);
        assert_eq!(obs.pid, Some(1001));

        let asking = &sessions[1];
        assert_eq!(asking.status, WorkerStatus::NeedsInput);
        assert_eq!(asking.cwd.as_deref(), Some("/home/dev/Projects/vpn"));

        // A second scan reads nothing new and keeps the same answer.
        assert_eq!(state.scan(&kiro, &leases, &procs, now), sessions);
    }

    #[test]
    fn a_session_without_a_log_uses_the_heartbeat() {
        let kiro = fixture();
        let leases = read_leases(&kiro);
        let procs = ProcTable::new([kiro_proc(1004)]);
        let history = kiro.join("sessions/cli/sess_44444444-dddd-4ddd-8ddd-000000000004.history");
        let beat = modified(&history).unwrap();

        let mut state = KiroState::default();
        let fresh = state.scan(&kiro, &leases, &procs, beat + Duration::from_secs(3));
        assert_eq!(fresh.len(), 1);
        assert_eq!(fresh[0].status, WorkerStatus::Working);
        assert_eq!(fresh[0].cwd, None, "not in the index");
        let quiet = state.scan(&kiro, &leases, &procs, beat + Duration::from_secs(120));
        assert_eq!(quiet[0].status, WorkerStatus::Idle);
    }

    #[test]
    fn missing_kiro_dir_has_no_leases() {
        assert!(read_leases(Path::new("/definitely/not/here")).is_empty());
    }

    /// Prints the Kiro sessions on every host. Run with
    /// `cargo test live_kiro -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "reads ~/.kiro on this machine"]
    async fn live_kiro() {
        let source = KiroSource::new();
        for host in crate::sources::host::discover().await {
            let leases = match host.home().await {
                Ok(home) => read_leases(&home.join(".kiro")).len(),
                Err(_) => 0,
            };
            match source.poll(&host).await {
                Ok(obs) => {
                    let mut counts: HashMap<WorkerStatus, usize> = HashMap::new();
                    obs.iter()
                        .for_each(|o| *counts.entry(o.status).or_default() += 1);
                    println!(
                        "{host}: {leases} leases, {} live sessions {counts:?}",
                        obs.len()
                    );
                }
                Err(err) => println!("{host}: error {err:#}"),
            }
        }
    }
}
