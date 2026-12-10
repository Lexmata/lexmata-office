//! Reads agents from herdr's `herdr api snapshot`, on each host.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{Context, bail};
use serde::Deserialize;

use super::host::Host;
use super::{AgentKind, BoxFuture, Observation, RepoInfo, Source, SourceKind, WorkerStatus};

const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(5);
/// How long a repo lookup stays fresh; branches change, so not forever.
const REPO_TTL: Duration = Duration::from_secs(15);
/// How long to wait before looking for herdr again on a host that lacked it.
const MISSING_RETRY: Duration = Duration::from_secs(60);

#[derive(Debug, Deserialize)]
struct Envelope {
    result: Option<EnvelopeResult>,
    error: Option<EnvelopeError>,
}

#[derive(Debug, Deserialize)]
struct EnvelopeResult {
    snapshot: Snapshot,
}

#[derive(Debug, Deserialize)]
struct EnvelopeError {
    #[serde(default)]
    code: String,
    #[serde(default)]
    message: String,
}

#[derive(Debug, Deserialize)]
struct Snapshot {
    #[serde(default)]
    agents: Vec<HerdrAgent>,
}

/// The fields of herdr's `AgentInfo` that the office uses.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct HerdrAgent {
    pub agent: Option<String>,
    pub display_agent: Option<String>,
    pub agent_status: String,
    pub cwd: Option<String>,
    pub foreground_cwd: Option<String>,
    pub pane_id: String,
    pub focused: bool,
    pub title: Option<String>,
    pub terminal_title_stripped: Option<String>,
    pub completion_seq: Option<u64>,
}

impl HerdrAgent {
    /// The directory the agent is working in.
    pub fn working_dir(&self) -> Option<&str> {
        self.foreground_cwd
            .as_deref()
            .or(self.cwd.as_deref())
            .filter(|d| !d.is_empty())
    }

    pub fn kind(&self) -> AgentKind {
        self.agent
            .clone()
            .or_else(|| self.display_agent.clone())
            .unwrap_or_else(|| "unknown".to_owned())
            .into()
    }

    /// Maps herdr's `AgentStatus` (`idle`, `working`, `blocked`, `done`, `unknown`).
    pub fn status(&self) -> WorkerStatus {
        match self.agent_status.as_str() {
            "working" => WorkerStatus::Working,
            "blocked" => WorkerStatus::NeedsInput,
            "done" => WorkerStatus::Done,
            // `idle`, `unknown`, and anything a newer herdr adds.
            _ => WorkerStatus::Idle,
        }
    }

    pub fn observation(&self, host_id: &str, repo: Option<RepoInfo>) -> Observation {
        Observation {
            id: format!("herdr:{host_id}:{}", self.pane_id),
            host: host_id.to_owned(),
            kind: self.kind(),
            source: SourceKind::Herdr,
            cwd: self.working_dir().map(str::to_owned),
            repo,
            title: self
                .title
                .clone()
                .or_else(|| self.terminal_title_stripped.clone())
                .filter(|t| !t.trim().is_empty()),
            status: self.status(),
            completions: self.completion_seq.unwrap_or(0),
            focused: self.focused,
        }
    }
}

/// Parses `herdr api snapshot` output. `Ok(None)` means herdr answered that
/// no server is running, which is not a failure: there are simply no agents.
pub fn parse_snapshot(json: &str) -> anyhow::Result<Option<Vec<HerdrAgent>>> {
    let envelope: Envelope =
        serde_json::from_str(json).context("herdr snapshot is not valid JSON")?;
    match (envelope.result, envelope.error) {
        (Some(result), _) => Ok(Some(result.snapshot.agents)),
        (None, Some(error)) => {
            eprintln!("[office] herdr: {} ({})", error.message, error.code);
            Ok(None)
        }
        (None, None) => bail!("herdr snapshot has neither result nor error"),
    }
}

/// Values remembered with the time they were looked up.
type Cache<K, V> = Mutex<HashMap<K, (Instant, V)>>;

#[derive(Default)]
pub struct HerdrSource {
    /// Resolved herdr executable per host; `None` when herdr is not installed.
    programs: Cache<Host, Option<String>>,
    repos: Cache<(Host, String), Option<RepoInfo>>,
}

impl HerdrSource {
    pub fn new() -> Self {
        Self::default()
    }

    /// Finds herdr on `host`. Inside WSL, `wsl -e` skips the login shell, so
    /// `~/.local/bin` is not on PATH: resolve the absolute path once instead.
    async fn program(&self, host: &Host) -> Option<String> {
        if let Some((checked, program)) = self.programs.lock().unwrap().get(host)
            && (program.is_some() || checked.elapsed() < MISSING_RETRY)
        {
            return program.clone();
        }
        let program = match host {
            Host::Local => Some("herdr".to_owned()),
            Host::Wsl(_) => host
                .run("sh", &["-lc", "command -v herdr"], Duration::from_secs(10))
                .await
                .ok()
                .map(|out| out.trim().to_owned())
                .filter(|path| !path.is_empty()),
        };
        if program.is_none() {
            eprintln!("[office] herdr not found on {host}");
        }
        self.programs
            .lock()
            .unwrap()
            .insert(host.clone(), (Instant::now(), program.clone()));
        program
    }

    async fn repo(&self, host: &Host, dir: &str) -> Option<RepoInfo> {
        let key = (host.clone(), dir.to_owned());
        if let Some((at, repo)) = self.repos.lock().unwrap().get(&key)
            && at.elapsed() < REPO_TTL
        {
            return repo.clone();
        }
        let repo = host.repo_info(dir).await;
        self.repos
            .lock()
            .unwrap()
            .insert(key, (Instant::now(), repo.clone()));
        repo
    }

    async fn snapshot(&self, host: &Host) -> anyhow::Result<Vec<Observation>> {
        let Some(program) = self.program(host).await else {
            return Ok(Vec::new());
        };
        let output = match tokio::time::timeout(
            SNAPSHOT_TIMEOUT,
            host.command(&program, &["api", "snapshot"]).output(),
        )
        .await
        {
            Err(_) => bail!("herdr snapshot timed out on {host}"),
            // Not installed (or not on PATH) on the local machine.
            Ok(Err(err)) if err.kind() == std::io::ErrorKind::NotFound => {
                self.programs
                    .lock()
                    .unwrap()
                    .insert(host.clone(), (Instant::now(), None));
                return Ok(Vec::new());
            }
            Ok(result) => result.with_context(|| format!("could not run herdr on {host}"))?,
        };
        // herdr reports "no server" as an error envelope, possibly with a
        // non-zero exit, so read stdout before judging the exit status.
        let stdout = String::from_utf8_lossy(&output.stdout);
        let agents = match parse_snapshot(&stdout) {
            Ok(agents) => agents.unwrap_or_default(),
            Err(_) if !output.status.success() => bail!(
                "herdr failed on {host} ({}): {}",
                output.status,
                String::from_utf8_lossy(&output.stderr).trim()
            ),
            Err(err) => return Err(err),
        };

        let host_id = host.id();
        let mut observations = Vec::with_capacity(agents.len());
        for agent in &agents {
            let repo = match agent.working_dir() {
                Some(dir) => self.repo(host, dir).await,
                None => None,
            };
            observations.push(agent.observation(&host_id, repo));
        }
        Ok(observations)
    }
}

impl Source for HerdrSource {
    fn name(&self) -> &'static str {
        "herdr"
    }

    fn poll<'a>(&'a self, host: &'a Host) -> BoxFuture<'a, anyhow::Result<Vec<Observation>>> {
        Box::pin(self.snapshot(host))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WSL: &str = include_str!("../../fixtures/herdr/wsl-snapshot.json");
    const WINDOWS: &str = include_str!("../../fixtures/herdr/windows-snapshot.json");
    const ERROR: &str = include_str!("../../fixtures/herdr/error.json");

    fn agents(json: &str) -> Vec<HerdrAgent> {
        parse_snapshot(json).unwrap().unwrap()
    }

    #[test]
    fn parses_agents_not_plain_panes() {
        let wsl = agents(WSL);
        assert_eq!(wsl.len(), 5);
        assert!(
            wsl.iter().all(|a| a.pane_id != "w9:p1"),
            "plain shells are not workers"
        );
        assert_eq!(agents(WINDOWS).len(), 1);
    }

    #[test]
    fn maps_every_herdr_status() {
        let statuses: Vec<_> = agents(WSL).iter().map(HerdrAgent::status).collect();
        assert_eq!(
            statuses,
            vec![
                WorkerStatus::Idle,
                WorkerStatus::Done,
                WorkerStatus::NeedsInput,
                WorkerStatus::Working,
                WorkerStatus::Idle,
            ]
        );
    }

    #[test]
    fn builds_observations() {
        let wsl = agents(WSL);
        let obs = wsl[2].observation("wsl:Ubuntu", None);
        assert_eq!(obs.id, "herdr:wsl:Ubuntu:w15:p1");
        assert_eq!(obs.kind, AgentKind::Kiro);
        assert_eq!(obs.title.as_deref(), Some("Allow edit"));
        assert_eq!(
            obs.cwd.as_deref(),
            Some("/home/dev/Projects/office/.worktrees/feature/x")
        );
        assert_eq!(obs.completions, 3);
        assert!(obs.focused);
    }

    #[test]
    fn falls_back_for_missing_fields() {
        let wsl = agents(WSL);
        let codex = wsl[3].observation("wsl:Ubuntu", None);
        assert_eq!(codex.kind, AgentKind::Other("codex".into()));
        assert_eq!(codex.title.as_deref(), Some("Refactor parser"));
        assert_eq!(codex.cwd, None);
        assert_eq!(codex.completions, 0);

        let windows = agents(WINDOWS);
        assert_eq!(
            windows[0].working_dir(),
            Some(r"C:\Users\dev\Projects\office")
        );
        assert_eq!(windows[0].completion_seq, None);
    }

    #[test]
    fn no_server_means_no_agents() {
        assert_eq!(parse_snapshot(ERROR).unwrap(), None);
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_snapshot("not json").is_err());
        assert!(parse_snapshot(r#"{"id":"x"}"#).is_err());
    }

    /// Prints what herdr reports on every host. Run with
    /// `cargo test live_snapshot -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "needs herdr running on this machine"]
    async fn live_snapshot() {
        let source = HerdrSource::new();
        for host in crate::sources::host::discover().await {
            match source.poll(&host).await {
                Ok(observations) => {
                    println!("{host}: {} agents", observations.len());
                    for o in observations {
                        let repo = o.repo.as_ref().map(|r| {
                            format!("{} @ {:?} wt={}", r.name, r.branch, r.worktree.is_some())
                        });
                        println!(
                            "  {} {:?} {:?} {:?} {}",
                            o.id,
                            o.kind,
                            o.status,
                            repo,
                            o.title.unwrap_or_default()
                        );
                    }
                }
                Err(err) => println!("{host}: error {err:#}"),
            }
        }
    }
}
