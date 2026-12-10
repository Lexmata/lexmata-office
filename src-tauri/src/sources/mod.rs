//! Data sources that discover AI agents and report them as workers.

pub mod claude;
pub mod fake;
pub mod herdr;
pub mod host;
pub mod kiro;
pub mod procs;
pub mod tail;

use std::future::Future;
use std::pin::Pin;

use serde::{Deserialize, Serialize};

use host::Host;

/// A boxed, sendable future; keeps [`Source`] usable as a trait object.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// What a worker is doing, as shown in the office.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WorkerStatus {
    Working,
    Idle,
    Done,
    NeedsInput,
    Error,
    Gone,
}

/// Which agent program a worker runs. Serialised as a lower-case string.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum AgentKind {
    Claude,
    Kiro,
    Other(String),
}

impl From<String> for AgentKind {
    fn from(value: String) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "claude" => Self::Claude,
            "kiro" => Self::Kiro,
            other => Self::Other(other.to_owned()),
        }
    }
}

impl From<AgentKind> for String {
    fn from(kind: AgentKind) -> Self {
        match kind {
            AgentKind::Claude => "claude".to_owned(),
            AgentKind::Kiro => "kiro".to_owned(),
            AgentKind::Other(name) => name,
        }
    }
}

/// Where a worker was observed. Higher-priority sources win when deduping.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceKind {
    Fake,
    ClaudeTranscript,
    Kiro,
    Herdr,
}

/// The git repository a worker's directory belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    /// Main working tree root, shared by all of the repo's worktrees.
    pub root: String,
    pub name: String,
    pub branch: Option<String>,
    /// The linked worktree's root, when the worker is in one.
    pub worktree: Option<String>,
}

/// One sighting of an agent by a source, before the merger adds timing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    /// Stable id: source, host and the source's own pane or session id.
    pub id: String,
    /// `windows` or `wsl:<distro>`.
    pub host: String,
    pub kind: AgentKind,
    pub source: SourceKind,
    pub cwd: Option<String>,
    pub repo: Option<RepoInfo>,
    pub title: Option<String>,
    pub status: WorkerStatus,
    pub completions: u64,
    pub focused: bool,
    /// The agent's process id on its host, when the source knows it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
    /// The office on the local network this worker belongs to; `None` for this machine's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub office: Option<String>,
}

/// A worker as published to the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Worker {
    #[serde(flatten)]
    pub observed: Observation,
    /// Unix time in milliseconds when `status` last changed.
    pub since_ms: u64,
}

/// Something that can list the agents running on one host.
pub trait Source: Send + Sync {
    /// Short name for logs.
    fn name(&self) -> &'static str;

    /// Observes every agent this source can see on `host`.
    fn poll<'a>(&'a self, host: &'a Host) -> BoxFuture<'a, anyhow::Result<Vec<Observation>>>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_kind_round_trips_as_a_string() {
        let kinds: Vec<AgentKind> = serde_json::from_str(r#"["Claude","kiro","codex"]"#).unwrap();
        assert_eq!(
            kinds,
            vec![
                AgentKind::Claude,
                AgentKind::Kiro,
                AgentKind::Other("codex".into())
            ]
        );
        assert_eq!(
            serde_json::to_string(&kinds).unwrap(),
            r#"["claude","kiro","codex"]"#
        );
    }

    #[test]
    fn worker_serialises_flat_and_camel_case() {
        let worker = Worker {
            observed: Observation {
                id: "herdr:windows:w1:p1".into(),
                host: "windows".into(),
                kind: AgentKind::Claude,
                source: SourceKind::Herdr,
                cwd: None,
                repo: None,
                title: None,
                status: WorkerStatus::NeedsInput,
                completions: 3,
                focused: false,
                pid: None,
                office: None,
            },
            since_ms: 42,
        };
        let json = serde_json::to_value(&worker).unwrap();
        assert_eq!(json["status"], "needsInput");
        assert_eq!(json["sinceMs"], 42);
        assert_eq!(json["source"], "herdr");
        assert_eq!(json["kind"], "claude");
        assert!(json.get("pid").is_none(), "unknown pids are omitted");
    }
}
