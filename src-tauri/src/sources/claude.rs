//! Finds Claude Code sessions from running processes and transcripts, on each host.
//!
//! Claude Code keeps a profile directory (`~/.claude` by default; other
//! profiles via `CLAUDE_CONFIG_DIR`, commonly `~/.claude-*`, `~/.config/claude*`
//! or `~/.local/share/claude-profiles/*`). In each:
//!
//! - `sessions/<pid>.json`: one per session process, `{"pid", "sessionId",
//!   "cwd", "kind" (interactive, bg), "status" (busy, idle, waiting, shell),
//!   "waitingFor", "name", ...}`. Files of exited processes linger.
//! - `projects/<cwd with non-alphanumerics as '-'>/<sessionId>.jsonl`: the
//!   transcript. Conversation lines are `user`, `assistant` (with
//!   `message.stop_reason`) and `system` (`subtype: turn_duration` ends a
//!   turn); bookkeeping lines (`ai-title`, `api-request`, ...) are mixed in.
//!   Most lines carry the session's `cwd`.
//!
//! A worker is a live session process (status from its session file and
//! transcript), or a transcript written in the last [`UNTIED_FOR`] that no
//! live process claims (status from the transcript alone).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::Deserialize;

use super::host::{Host, RepoCache};
use super::procs::{self, ProcTable};
use super::tail::{TAIL_BYTES, Tail, WIDE_TAIL_BYTES};
use super::{AgentKind, BoxFuture, Observation, RepoInfo, Source, SourceKind, WorkerStatus};

/// With nothing else to go on, a write this recent means the session is busy.
const RECENT: Duration = Duration::from_secs(10);
/// A finished turn shows as Done for this long, then as Idle.
const DONE_FOR: Duration = Duration::from_secs(10 * 60);
/// A transcript with no live process is shown while it was written this recently.
const UNTIED_FOR: Duration = Duration::from_secs(30 * 60);
/// A mid-turn transcript with no live process and no writes for this long has
/// probably lost its process.
const STALLED: Duration = Duration::from_secs(2 * 60);
/// How often all `projects/` directories are listed for untied transcripts.
const SCAN_EVERY: Duration = Duration::from_secs(10);
/// How often the home directory is searched for profiles.
const PROFILES_EVERY: Duration = Duration::from_secs(60);

/// Tools that stop and wait for the user to answer.
const ASKING_TOOLS: [&str; 2] = ["AskUserQuestion", "ExitPlanMode"];

/// `sessions/<pid>.json`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionFile {
    pub pid: u32,
    pub session_id: String,
    pub cwd: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
    pub name: Option<String>,
    #[serde(default)]
    pub updated_at: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    #[serde(rename = "type")]
    kind: String,
    subtype: Option<String>,
    cwd: Option<String>,
    #[serde(default)]
    is_sidechain: bool,
    #[serde(default)]
    is_meta: bool,
    message: Option<Message>,
    ai_title: Option<String>,
    custom_title: Option<String>,
    summary: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Message {
    stop_reason: Option<String>,
    #[serde(default)]
    content: Option<Content>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Blocks(Vec<Block>),
}

#[derive(Debug, Deserialize)]
struct Block {
    #[serde(rename = "type")]
    kind: Option<String>,
    name: Option<String>,
    text: Option<String>,
}

impl Content {
    fn has(&self, kind: &str) -> bool {
        matches!(self, Self::Blocks(blocks) if blocks.iter().any(|b| b.kind.as_deref() == Some(kind)))
    }

    fn calls_tool(&self, names: &[&str]) -> bool {
        matches!(self, Self::Blocks(blocks) if blocks.iter().any(|b| {
            b.kind.as_deref() == Some("tool_use") && b.name.as_deref().is_some_and(|n| names.contains(&n))
        }))
    }

    fn first_text(&self) -> Option<&str> {
        match self {
            Self::Text(text) => Some(text),
            Self::Blocks(blocks) => blocks.iter().find_map(|b| b.text.as_deref()),
        }
    }
}

/// Where the conversation stands, according to the transcript.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Phase {
    #[default]
    Unknown,
    /// The model is thinking or streaming, or a prompt or tool result was just sent.
    Working,
    /// A tool call is running (or waiting on a permission prompt).
    ToolRunning,
    /// The model asked the user a question.
    Asking,
    /// The last turn finished.
    Ended,
    /// The user interrupted the turn.
    Interrupted,
}

/// What the transcript has told us so far.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Transcript {
    pub phase: Phase,
    /// Turns finished in the part of the transcript that was read.
    pub completions: u64,
    pub title: Option<String>,
    pub cwd: Option<String>,
}

impl Transcript {
    /// Folds in one transcript line. Bookkeeping lines change nothing.
    pub fn feed(&mut self, line: &str) {
        let Ok(line) = serde_json::from_str::<Line>(line) else {
            return;
        };
        if let Some(cwd) = line.cwd.filter(|c| !c.is_empty()) {
            self.cwd = Some(cwd);
        }
        let content = line.message.as_ref().and_then(|m| m.content.as_ref());
        let phase = match line.kind.as_str() {
            "custom-title" => return self.set_title(line.custom_title),
            "ai-title" => return self.set_title(line.ai_title),
            "summary" if self.title.is_none() => return self.set_title(line.summary),
            _ if line.is_sidechain => return,
            "user" => match content {
                Some(c) if c.has("tool_result") => Phase::Working,
                Some(c) => match c.first_text() {
                    Some(t) if t.starts_with("[Request interrupted") => Phase::Interrupted,
                    // Slash-command echoes and injected context do not start a turn.
                    Some(t) if t.starts_with("<command-") || t.starts_with("<local-command") => {
                        return;
                    }
                    _ if line.is_meta => return,
                    _ => Phase::Working,
                },
                None => return,
            },
            "assistant" => match line.message.as_ref().and_then(|m| m.stop_reason.as_deref()) {
                None => Phase::Working,
                Some("tool_use") => match content {
                    Some(c) if c.calls_tool(&ASKING_TOOLS) => Phase::Asking,
                    Some(c) if c.has("tool_use") => Phase::ToolRunning,
                    _ => Phase::Working,
                },
                Some(_) => Phase::Ended,
            },
            "system" => match line.subtype.as_deref() {
                Some("turn_duration") => Phase::Ended,
                Some("api_error") => Phase::Working,
                _ => return,
            },
            "api-request" => Phase::Working,
            _ => return,
        };
        if phase == Phase::Ended && self.phase != Phase::Ended {
            self.completions += 1;
        }
        self.phase = phase;
    }

    fn set_title(&mut self, title: Option<String>) {
        if let Some(title) = title.filter(|t| !t.trim().is_empty()) {
            self.title = Some(title);
        }
    }

    /// The worker status, from the live session's own status when there is one.
    ///
    /// `session_status` is the session file's status; `alive` says a process
    /// still owns the transcript; `quiet_for` is the time since its last write.
    pub fn status(
        &self,
        session_status: Option<&str>,
        alive: bool,
        quiet_for: Duration,
    ) -> WorkerStatus {
        match session_status {
            Some("waiting") => return WorkerStatus::NeedsInput,
            Some("busy") if self.phase == Phase::Asking => return WorkerStatus::NeedsInput,
            Some("busy") => return WorkerStatus::Working,
            Some("idle") if self.phase == Phase::Ended && quiet_for < DONE_FOR => {
                return WorkerStatus::Done;
            }
            Some("idle") => return WorkerStatus::Idle,
            _ => {}
        }
        match self.phase {
            Phase::Asking => WorkerStatus::NeedsInput,
            Phase::Working | Phase::ToolRunning if alive || quiet_for < STALLED => {
                WorkerStatus::Working
            }
            Phase::Ended if quiet_for < DONE_FOR => WorkerStatus::Done,
            Phase::Unknown if quiet_for < RECENT => WorkerStatus::Working,
            _ => WorkerStatus::Idle,
        }
    }
}

/// A Claude Code session, before repo lookup.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaudeSession {
    /// The session id, or `pid:<pid>` for a process without a session file.
    pub key: String,
    pub pid: Option<u32>,
    pub cwd: Option<String>,
    pub title: Option<String>,
    pub status: WorkerStatus,
    pub completions: u64,
}

impl ClaudeSession {
    pub fn observation(&self, host_id: &str, repo: Option<RepoInfo>) -> Observation {
        Observation {
            id: format!("claude:{host_id}:{}", self.key),
            host: host_id.to_owned(),
            kind: AgentKind::Claude,
            source: SourceKind::ClaudeTranscript,
            cwd: self.cwd.clone(),
            repo,
            title: self.title.clone(),
            status: self.status,
            completions: self.completions,
            focused: false,
            pid: self.pid,
            office: None,
        }
    }
}

/// The `projects/` subdirectory name Claude Code uses for `cwd`.
pub fn project_dir_name(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

fn is_profile(dir: &Path) -> bool {
    dir.join("projects").is_dir() || dir.join("sessions").is_dir()
}

/// Every Claude profile directory under `home`.
pub fn find_profiles(home: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut matching = |dir: PathBuf, prefix: &str| {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with(prefix) && entry.path().is_dir() && is_profile(&entry.path()) {
                found.push(entry.path());
            }
        }
    };
    // `~/.claude` and `~/.claude-<profile>`.
    matching(home.to_owned(), ".claude");
    // XDG-style `~/.config/claude`, `~/.config/claude-<profile>`.
    matching(home.join(".config"), "claude");
    // Profile managers that keep one directory per profile.
    matching(home.join(".local/share/claude-profiles"), "");
    found.sort();
    found.dedup();
    found
}

/// Live session files in `profile/sessions`, keyed by pid.
fn live_session_files(profile: &Path, procs: &ProcTable) -> Vec<SessionFile> {
    let Ok(entries) = std::fs::read_dir(profile.join("sessions")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let pid: u32 = name.to_str()?.strip_suffix(".json")?.parse().ok()?;
            if !procs.get(pid).is_some_and(|p| p.looks_like_claude()) {
                return None;
            }
            let file: SessionFile =
                serde_json::from_slice(&std::fs::read(entry.path()).ok()?).ok()?;
            (file.pid == pid).then_some(file)
        })
        .collect()
}

/// Session ids of session files whose process is gone.
fn dead_session_ids(profile: &Path, live_pids: &HashSet<u32>) -> HashSet<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Id {
        session_id: String,
    }
    let Ok(entries) = std::fs::read_dir(profile.join("sessions")) else {
        return HashSet::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let pid: u32 = name.to_str()?.strip_suffix(".json")?.parse().ok()?;
            if live_pids.contains(&pid) {
                return None;
            }
            let id: Id = serde_json::from_slice(&std::fs::read(entry.path()).ok()?).ok()?;
            Some(id.session_id)
        })
        .collect()
}

/// The newest `*.jsonl` directly in `dir`, with its mtime.
fn newest_transcript(dir: &Path) -> Option<(PathBuf, SystemTime)> {
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "jsonl"))
        .filter_map(|e| Some((e.path(), e.metadata().ok()?.modified().ok()?)))
        .max_by_key(|(_, t)| *t)
}

/// What is remembered about one host's Claude profiles between polls.
#[derive(Debug, Default)]
pub struct ClaudeState {
    /// Profiles outside the usual places (`CLAUDE_CONFIG_DIR` on this machine).
    extra_profiles: Vec<PathBuf>,
    profiles: Vec<PathBuf>,
    profiles_found: Option<Instant>,
    /// Recently written transcripts, newest per project directory.
    recent: Vec<PathBuf>,
    /// Session ids whose process is known to have exited.
    dead: HashSet<String>,
    scanned: Option<Instant>,
    transcripts: HashMap<PathBuf, (Tail, Transcript)>,
}

impl ClaudeState {
    fn refresh_profiles(&mut self, home: &Path) {
        if self
            .profiles_found
            .is_none_or(|at| at.elapsed() >= PROFILES_EVERY)
        {
            self.profiles = find_profiles(home);
            for dir in &self.extra_profiles {
                if is_profile(dir) && !self.profiles.contains(dir) {
                    self.profiles.push(dir.clone());
                }
            }
            self.profiles_found = Some(Instant::now());
        }
    }

    /// Lists every `projects/*/` for transcripts written in the last [`UNTIED_FOR`].
    fn rescan(&mut self, procs: &ProcTable, now: SystemTime) {
        self.recent.clear();
        self.dead.clear();
        let live: HashSet<u32> = procs.iter().map(|p| p.pid).collect();
        for profile in &self.profiles {
            self.dead.extend(dead_session_ids(profile, &live));
            let Ok(projects) = std::fs::read_dir(profile.join("projects")) else {
                continue;
            };
            for project in projects.flatten() {
                if let Some((path, at)) = newest_transcript(&project.path())
                    && now.duration_since(at).unwrap_or_default() < UNTIED_FOR
                {
                    self.recent.push(path);
                }
            }
        }
        self.scanned = Some(Instant::now());
    }

    /// Reads what `path` gained since the last poll.
    fn follow(&mut self, path: &Path) -> Option<(Transcript, SystemTime)> {
        let (tail, transcript) = self.transcripts.entry(path.to_owned()).or_default();
        let first = tail.modified.is_none();
        let Ok(lines) = tail.read_new(path, TAIL_BYTES) else {
            self.transcripts.remove(path);
            return None;
        };
        lines.iter().for_each(|l| transcript.feed(l));
        // A few huge bookkeeping lines can fill the whole tail: look further once.
        if first && transcript.phase == Phase::Unknown {
            tail.reset();
            *transcript = Transcript::default();
            if let Ok(lines) = tail.read_new(path, WIDE_TAIL_BYTES) {
                lines.iter().for_each(|l| transcript.feed(l));
            }
        }
        Some((transcript.clone(), tail.modified?))
    }

    /// Every Claude session on the host whose home is `home`.
    pub fn scan(&mut self, home: &Path, procs: &ProcTable, now: SystemTime) -> Vec<ClaudeSession> {
        self.refresh_profiles(home);
        if self.scanned.is_none_or(|at| at.elapsed() >= SCAN_EVERY) {
            self.rescan(procs, now);
        }

        // Live sessions: newest session file per pid, across profiles.
        let mut by_pid: HashMap<u32, (PathBuf, SessionFile)> = HashMap::new();
        for profile in &self.profiles {
            for file in live_session_files(profile, procs) {
                match by_pid.get(&file.pid) {
                    Some((_, existing)) if existing.updated_at >= file.updated_at => {}
                    _ => {
                        by_pid.insert(file.pid, (profile.clone(), file));
                    }
                }
            }
        }

        let mut sessions = Vec::new();
        let mut used: HashSet<PathBuf> = HashSet::new();
        let mut live_projects: HashSet<String> = HashSet::new();
        let quiet = |at: SystemTime| now.duration_since(at).unwrap_or_default();

        let mut live: Vec<_> = by_pid.into_values().collect();
        live.sort_by(|a, b| a.1.session_id.cmp(&b.1.session_id));
        for (profile, file) in live {
            let project = file.cwd.as_deref().map(project_dir_name);
            let transcript = project.as_ref().and_then(|p| {
                let dir = profile.join("projects").join(p);
                let own = dir.join(format!("{}.jsonl", file.session_id));
                if own.is_file() {
                    Some(own)
                } else {
                    newest_transcript(&dir).map(|(path, _)| path)
                }
            });
            let read = transcript.as_ref().and_then(|t| self.follow(t));
            if let Some(t) = transcript {
                used.insert(t);
            }
            live_projects.extend(project);
            let (info, quiet_for) = match read {
                Some((info, at)) => (info, quiet(at)),
                None => (Transcript::default(), Duration::MAX),
            };
            sessions.push(ClaudeSession {
                key: file.session_id.clone(),
                pid: Some(file.pid),
                cwd: file.cwd.clone().or(info.cwd.clone()),
                title: info.title.clone().or(file.name.clone()),
                status: info.status(file.status.as_deref(), true, quiet_for),
                completions: info.completions,
            });
        }

        // Live processes without a session file (older Claude Code, or a
        // process list that knows the cwd): the newest transcript of their cwd.
        let mut orphans: Vec<_> = procs
            .iter()
            .filter(|p| p.is_claude_session() && !sessions.iter().any(|s| s.pid == Some(p.pid)))
            .filter_map(|p| Some((p.pid, p.cwd.clone()?)))
            .collect();
        orphans.sort();
        for (pid, cwd) in orphans {
            let project = project_dir_name(&cwd);
            let transcript = self
                .profiles
                .iter()
                .filter_map(|profile| newest_transcript(&profile.join("projects").join(&project)))
                .filter(|(path, _)| !used.contains(path))
                .max_by_key(|(_, at)| *at)
                .map(|(path, _)| path);
            let read = transcript.as_ref().and_then(|t| self.follow(t));
            if let Some(t) = transcript {
                used.insert(t);
            }
            live_projects.insert(project);
            let (info, quiet_for) = match read {
                Some((info, at)) => (info, quiet(at)),
                None => (Transcript::default(), Duration::MAX),
            };
            sessions.push(ClaudeSession {
                key: format!("pid:{pid}"),
                pid: Some(pid),
                title: info.title.clone(),
                status: info.status(None, true, quiet_for),
                completions: info.completions,
                cwd: Some(cwd),
            });
        }

        // Recent transcripts nobody live claims, e.g. headless or SDK runs.
        let recent: Vec<PathBuf> = self.recent.clone();
        for path in recent {
            let project = path
                .parent()
                .and_then(Path::file_name)
                .map(|n| n.to_string_lossy().into_owned());
            let session_id = path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            if used.contains(&path)
                || project.is_some_and(|p| live_projects.contains(&p))
                || self.dead.contains(&session_id)
            {
                continue;
            }
            let Some((info, at)) = self.follow(&path) else {
                continue;
            };
            if quiet(at) >= UNTIED_FOR {
                continue;
            }
            used.insert(path);
            sessions.push(ClaudeSession {
                key: session_id,
                pid: None,
                cwd: info.cwd.clone(),
                title: info.title.clone(),
                status: info.status(None, false, quiet(at)),
                completions: info.completions,
            });
        }

        self.transcripts.retain(|path, _| used.contains(path));
        sessions
    }
}

#[derive(Default)]
pub struct ClaudeSource {
    state: Arc<Mutex<HashMap<Host, ClaudeState>>>,
    repos: RepoCache,
}

impl ClaudeSource {
    pub fn new() -> Self {
        Self::default()
    }

    async fn sessions(&self, host: &Host) -> anyhow::Result<Vec<Observation>> {
        let home = host.home().await?;
        let procs = procs::processes(host).await?;
        let sessions = {
            let state = Arc::clone(&self.state);
            let host = host.clone();
            tokio::task::spawn_blocking(move || {
                let mut state = state.lock().unwrap();
                let state = state.entry(host.clone()).or_insert_with(|| ClaudeState {
                    // The app's own environment only describes the local machine.
                    extra_profiles: match host {
                        Host::Local => std::env::var_os("CLAUDE_CONFIG_DIR")
                            .map(PathBuf::from)
                            .into_iter()
                            .collect(),
                        Host::Wsl(_) => Vec::new(),
                    },
                    ..ClaudeState::default()
                });
                state.scan(&home, &procs, SystemTime::now())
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

impl Source for ClaudeSource {
    fn name(&self) -> &'static str {
        "claude"
    }

    fn poll<'a>(&'a self, host: &'a Host) -> BoxFuture<'a, anyhow::Result<Vec<Observation>>> {
        Box::pin(self.sessions(host))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::procs::Proc;
    use std::fs::File;

    fn fixtures() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/claude")
    }

    fn read(name: &str) -> Transcript {
        let text = std::fs::read_to_string(fixtures().join("transcripts").join(name)).unwrap();
        let mut t = Transcript::default();
        text.lines().for_each(|l| t.feed(l));
        t
    }

    fn copy_dir(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap().flatten() {
            let target = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_dir(&entry.path(), &target);
            } else {
                std::fs::copy(entry.path(), &target).unwrap();
            }
        }
    }

    /// A copy of the fixture home, with every transcript written `age` ago
    /// unless `ages` says otherwise.
    fn home(test: &str, now: SystemTime, ages: &[(&str, u64)]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("office-claude-{test}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        copy_dir(&fixtures().join("home"), &dir);
        fn touch_all(dir: &Path, now: SystemTime, ages: &[(&str, u64)]) {
            for entry in std::fs::read_dir(dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    touch_all(&path, now, ages);
                } else if path.extension().is_some_and(|e| e == "jsonl") {
                    let name = path.file_stem().unwrap().to_string_lossy().into_owned();
                    let age = ages
                        .iter()
                        .find(|(prefix, _)| name.starts_with(prefix))
                        .map_or(60, |(_, age)| *age);
                    File::options()
                        .write(true)
                        .open(&path)
                        .unwrap()
                        .set_modified(now - Duration::from_secs(age))
                        .unwrap();
                }
            }
        }
        touch_all(&dir, now, ages);
        dir
    }

    fn claude(pid: u32, args: &str, cwd: &str) -> Proc {
        Proc {
            pid,
            name: "claude".into(),
            args: Some(args.into()),
            cwd: Some(cwd.into()),
        }
    }

    #[test]
    fn project_dirs_replace_every_non_alphanumeric() {
        assert_eq!(
            project_dir_name("/home/dev/Projects/lexmata-office"),
            "-home-dev-Projects-lexmata-office"
        );
        assert_eq!(
            project_dir_name(r"C:\Users\dev\Projects\a.b_c"),
            "C--Users-dev-Projects-a-b-c"
        );
    }

    #[test]
    fn phases_from_transcripts() {
        let home = fixtures().join("home");
        let office = std::fs::read_to_string(home.join(
            ".claude/projects/-home-dev-Projects-office/aaaaaaaa-0000-4000-8000-000000000001.jsonl",
        ))
        .unwrap();
        let mut t = Transcript::default();
        office.lines().for_each(|l| t.feed(l));
        assert_eq!(t.phase, Phase::ToolRunning);
        assert_eq!(
            t.completions, 1,
            "two end_turn lines and a turn_duration are one turn"
        );
        assert_eq!(t.title.as_deref(), Some("Add a settings page"));
        assert_eq!(t.cwd.as_deref(), Some("/home/dev/Projects/office"));

        assert_eq!(read("interrupted.jsonl").phase, Phase::Interrupted);
        assert_eq!(read("plan.jsonl").phase, Phase::Asking);
        assert_eq!(
            read("command.jsonl").phase,
            Phase::Ended,
            "slash commands are not turns"
        );
        assert_eq!(
            read("sidechain.jsonl").phase,
            Phase::Ended,
            "subagent lines are skipped"
        );
    }

    #[test]
    fn garbage_lines_change_nothing() {
        let mut t = Transcript::default();
        for line in [
            "",
            "not json",
            "{}",
            r#"{"type":"user"}"#,
            r#"{"type":"assistant","message":{"content":7}}"#,
        ] {
            t.feed(line);
        }
        assert_eq!(t, Transcript::default());
    }

    #[test]
    fn status_prefers_the_session_file() {
        let t = |phase| Transcript {
            phase,
            ..Transcript::default()
        };
        let s = Duration::from_secs;
        use WorkerStatus::*;
        assert_eq!(
            t(Phase::Ended).status(Some("waiting"), true, s(1)),
            NeedsInput
        );
        assert_eq!(t(Phase::Ended).status(Some("busy"), true, s(1)), Working);
        assert_eq!(
            t(Phase::Asking).status(Some("busy"), true, s(1)),
            NeedsInput
        );
        assert_eq!(t(Phase::Ended).status(Some("idle"), true, s(60)), Done);
        assert_eq!(t(Phase::Ended).status(Some("idle"), true, s(3600)), Idle);
        assert_eq!(t(Phase::ToolRunning).status(Some("idle"), true, s(1)), Idle);
        // Transcript only.
        assert_eq!(t(Phase::ToolRunning).status(None, true, s(900)), Working);
        assert_eq!(
            t(Phase::ToolRunning).status(None, false, s(900)),
            Idle,
            "stalled"
        );
        assert_eq!(
            t(Phase::Working).status(Some("shell"), false, s(5)),
            Working
        );
        assert_eq!(t(Phase::Asking).status(None, false, s(5)), NeedsInput);
        assert_eq!(t(Phase::Interrupted).status(None, true, s(1)), Idle);
        assert_eq!(
            t(Phase::Unknown).status(None, true, s(3)),
            Working,
            "recent write"
        );
        assert_eq!(t(Phase::Unknown).status(None, true, s(30)), Idle);
    }

    #[test]
    fn finds_profiles_with_projects_or_sessions() {
        let home = fixtures().join("home");
        let names: Vec<String> = find_profiles(&home)
            .iter()
            .map(|p| {
                p.strip_prefix(&home)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect();
        assert_eq!(
            names,
            vec![
                ".claude",
                ".config/claude-work",
                ".local/share/claude-profiles/personal"
            ]
        );
    }

    #[test]
    fn scans_live_sessions_orphans_and_recent_transcripts() {
        let now = SystemTime::now();
        let home = home(
            "scan",
            now,
            &[
                ("dddddddd-0000-4000-8000-0000000000ff", 1200),
                ("dddd", 300),
            ],
        );
        let procs = ProcTable::new([
            claude(2001, "claude", "/home/dev/Projects/office"),
            claude(2002, "claude --resume", "/home/dev/Projects/vpn"),
            claude(2003, "claude", "/home/dev/Projects/site"),
            claude(2004, "claude --continue", "/home/dev/Projects/api"),
            claude(2005, "/home/dev/.local/bin/claude daemon run", "/home/dev"),
        ]);
        let mut state = ClaudeState::default();
        let sessions = state.scan(&home, &procs, now);
        let by_key = |key: &str| {
            sessions
                .iter()
                .find(|s| s.key.starts_with(key))
                .unwrap_or_else(|| panic!("no session {key} in {sessions:#?}"))
        };
        assert_eq!(sessions.len(), 5, "{sessions:#?}");

        let office = by_key("aaaa");
        assert_eq!(office.pid, Some(2001));
        assert_eq!(office.status, WorkerStatus::Working);
        assert_eq!(office.title.as_deref(), Some("Add a settings page"));
        assert_eq!(office.completions, 1);
        let obs = office.observation("wsl:Ubuntu", None);
        assert_eq!(
            obs.id,
            "claude:wsl:Ubuntu:aaaaaaaa-0000-4000-8000-000000000001"
        );
        assert_eq!(obs.source, SourceKind::ClaudeTranscript);
        assert_eq!(obs.pid, Some(2001));

        assert_eq!(by_key("bbbb").status, WorkerStatus::NeedsInput);

        let site = by_key("cccc");
        assert_eq!(
            site.status,
            WorkerStatus::Done,
            "idle after a finished turn"
        );
        assert_eq!(
            site.title.as_deref(),
            Some("Footer fix"),
            "custom title wins"
        );

        let api = by_key("pid:2004");
        assert_eq!(api.status, WorkerStatus::Working, "streaming");
        assert_eq!(api.cwd.as_deref(), Some("/home/dev/Projects/api"));

        let notes = by_key("dddddddd-0000-4000-8000-000000000004");
        assert_eq!(notes.pid, None, "no live process");
        assert_eq!(notes.status, WorkerStatus::Done);
        assert_eq!(notes.cwd.as_deref(), Some("/home/dev/Projects/notes"));

        assert!(
            sessions.iter().all(|s| !s.key.starts_with("eeee")),
            "the dead session's transcript is not shown"
        );

        // Polling again reads nothing new and answers the same.
        assert_eq!(state.scan(&home, &procs, now), sessions);
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn old_transcripts_without_a_process_are_ignored() {
        let now = SystemTime::now();
        let home = home("old", now, &[("", 3 * 3600)]);
        let mut state = ClaudeState::default();
        let sessions = state.scan(&home, &ProcTable::default(), now);
        assert!(sessions.is_empty(), "{sessions:#?}");
        let _ = std::fs::remove_dir_all(&home);
    }

    /// Prints the Claude sessions on every host. Run with
    /// `cargo test live_claude -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "reads Claude profiles and processes on this machine"]
    async fn live_claude() {
        let source = ClaudeSource::new();
        for host in crate::sources::host::discover().await {
            let started = Instant::now();
            let _ = source.poll(&host).await;
            let first = started.elapsed();
            let started = Instant::now();
            let result = source.poll(&host).await;
            println!("{host}: first poll {first:?}, next {:?}", started.elapsed());
            match result {
                Ok(obs) => {
                    let live = obs.iter().filter(|o| o.pid.is_some()).count();
                    let mut counts: HashMap<WorkerStatus, usize> = HashMap::new();
                    obs.iter()
                        .for_each(|o| *counts.entry(o.status).or_default() += 1);
                    println!(
                        "{host}: {} sessions ({live} with a live process) {counts:?}",
                        obs.len()
                    );
                }
                Err(err) => println!("{host}: error {err:#}"),
            }
        }
    }
}
