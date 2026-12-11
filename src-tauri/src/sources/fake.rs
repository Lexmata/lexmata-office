//! A dev-only source that cycles made-up workers through every status.
//! Enabled with `OFFICE_FAKE=1`.

use std::time::{SystemTime, UNIX_EPOCH};

use super::host::Host;
use super::{AgentKind, BoxFuture, Observation, RepoInfo, Source, SourceKind, WorkerStatus};

/// Seconds each fake status lasts.
const STEP_SECS: u64 = 6;

const CYCLE: [WorkerStatus; 8] = [
    WorkerStatus::Working,
    WorkerStatus::Working,
    WorkerStatus::Idle,
    WorkerStatus::Done,
    WorkerStatus::NeedsInput,
    WorkerStatus::Working,
    WorkerStatus::Error,
    WorkerStatus::Idle,
];

/// (repo, kind, title) for each fake worker.
const CAST: [(&str, &str, &str); 7] = [
    ("lexmata-office", "claude", "Animating the office"),
    ("lexmata-office", "kiro", "Spec review"),
    ("lexmata-office", "claude", "Herdr source"),
    ("penguin", "claude", "Backup scheduler"),
    ("penguin", "codex", "Flaky test hunt"),
    ("corevpn", "kiro", "Tunnel handshake"),
    ("corevpn", "claude", "Release notes"),
];

/// The fake workers as they look `secs` seconds after the epoch.
pub fn fake_observations(secs: u64) -> Vec<Observation> {
    CAST.iter()
        .enumerate()
        .map(|(i, (repo, kind, title))| {
            // Offset each worker so they do not all change at once.
            let step = secs / STEP_SECS + (i as u64) * 3;
            let status = CYCLE[(step % CYCLE.len() as u64) as usize];
            Observation {
                id: format!("fake:local:{i}"),
                host: "local".to_owned(),
                kind: AgentKind::from((*kind).to_owned()),
                source: SourceKind::Fake,
                cwd: Some(format!("/fake/{repo}")),
                repo: Some(RepoInfo {
                    root: format!("/fake/{repo}"),
                    name: (*repo).to_owned(),
                    branch: Some(
                        if i % 2 == 0 {
                            "develop"
                        } else {
                            "feature/fake"
                        }
                        .to_owned(),
                    ),
                    worktree: None,
                }),
                title: Some((*title).to_owned()),
                status,
                completions: step / CYCLE.len() as u64,
                focused: i == 0,
                pid: None,
                office: None,
            }
        })
        .collect()
}

pub struct FakeSource;

impl Source for FakeSource {
    fn name(&self) -> &'static str {
        "fake"
    }

    fn poll<'a>(&'a self, host: &'a Host) -> BoxFuture<'a, anyhow::Result<Vec<Observation>>> {
        Box::pin(async move {
            if *host != Host::Local {
                return Ok(Vec::new());
            }
            let secs = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
            Ok(fake_observations(secs))
        })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn covers_every_live_status_over_a_cycle() {
        let seen: HashSet<_> = (0..CYCLE.len() as u64)
            .flat_map(|step| fake_observations(step * STEP_SECS))
            .map(|o| o.status)
            .collect();
        for status in [
            WorkerStatus::Working,
            WorkerStatus::Idle,
            WorkerStatus::Done,
            WorkerStatus::NeedsInput,
            WorkerStatus::Error,
        ] {
            assert!(seen.contains(&status), "{status:?} never shown");
        }
    }

    #[test]
    fn ids_are_stable_and_unique() {
        let a: Vec<_> = fake_observations(0).into_iter().map(|o| o.id).collect();
        let b: Vec<_> = fake_observations(1000).into_iter().map(|o| o.id).collect();
        assert_eq!(a, b);
        assert_eq!(a.iter().collect::<HashSet<_>>().len(), a.len());
    }
}
