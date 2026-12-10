//! Turns each poll's observations into a steady worker list and deltas.
//!
//! - Dedupe: when two sources report the same agent (same host, agent kind and
//!   cwd, and the same pid when both know it), the higher-priority source wins:
//!   herdr, then Kiro, then Claude transcripts. Same id: the same rule.
//! - Hysteresis: a status change, or a worker going missing, must persist for
//!   [`HYSTERESIS_MS`] before it is published, so flicker never reaches the scene.
//! - Other field changes (title, branch, focus, completions) publish at once.

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;

use crate::sources::{Observation, SourceKind, Worker, WorkerStatus};

pub const HYSTERESIS_MS: u64 = 1_500;

/// A cwd in a form that compares equal across sources: forward slashes, no
/// trailing slash, and case-folded on Windows, where paths ignore case.
fn cwd_key(host: &str, cwd: &str) -> String {
    let mut cwd = cwd.trim().replace('\\', "/");
    while cwd.len() > 1 && cwd.ends_with('/') {
        cwd.pop();
    }
    if host == "windows" {
        cwd = cwd.to_lowercase();
    }
    cwd
}

/// Drops observations of agents that a higher-priority source also reports.
///
/// Two observations from different sources are the same agent when office,
/// host, agent kind and cwd match and their pids do not disagree. Matching is one
/// to one: two Claude sessions in a directory where herdr sees one pane leave
/// one of them standing. Pid matches are taken first; ties go by id, so the
/// result does not depend on the order sources answered in.
pub fn dedupe(mut observations: Vec<Observation>) -> Vec<Observation> {
    observations.sort_by(|a, b| b.source.cmp(&a.source).then_with(|| a.id.cmp(&b.id)));
    let mut kept: Vec<Observation> = Vec::with_capacity(observations.len());
    let mut keys: Vec<Option<String>> = Vec::with_capacity(observations.len());
    // (index in `kept`, lower source) pairs already matched.
    let mut claimed: HashSet<(usize, SourceKind)> = HashSet::new();

    for obs in observations {
        let key = obs.cwd.as_deref().map(|cwd| cwd_key(&obs.host, cwd));
        let candidates = || {
            kept.iter().enumerate().filter(|(i, k)| {
                k.source > obs.source
                    && k.office == obs.office
                    && k.host == obs.host
                    && k.kind == obs.kind
                    && key.is_some()
                    && keys[*i] == key
                    && !claimed.contains(&(*i, obs.source))
            })
        };
        let same_pid = candidates().find(|(_, k)| k.pid.is_some() && k.pid == obs.pid);
        let matched = same_pid
            .or_else(|| candidates().find(|(_, k)| k.pid.is_none() || obs.pid.is_none()))
            .map(|(i, _)| i);
        match matched {
            Some(i) => {
                claimed.insert((i, obs.source));
            }
            None => {
                keys.push(key);
                kept.push(obs);
            }
        }
    }
    kept
}

/// Changes since the previous update, sent to the frontend as `office://delta`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Delta {
    /// Increases by one with every non-empty delta.
    pub seq: u64,
    pub added: Vec<Worker>,
    pub updated: Vec<Worker>,
    pub removed: Vec<String>,
}

impl Delta {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty() && self.updated.is_empty() && self.removed.is_empty()
    }
}

/// The full worker list, as of delta `seq`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub seq: u64,
    pub workers: Vec<Worker>,
}

#[derive(Debug)]
struct Tracked {
    worker: Worker,
    /// A status seen but not yet published, and when it was first seen.
    pending: Option<(WorkerStatus, u64)>,
    /// When the worker stopped being observed.
    missing_since: Option<u64>,
}

#[derive(Debug)]
pub struct Merger {
    tracked: BTreeMap<String, Tracked>,
    hysteresis_ms: u64,
    seq: u64,
}

impl Default for Merger {
    fn default() -> Self {
        Self::new(HYSTERESIS_MS)
    }
}

impl Merger {
    pub fn new(hysteresis_ms: u64) -> Self {
        Self {
            tracked: BTreeMap::new(),
            hysteresis_ms,
            seq: 0,
        }
    }

    /// The published workers, ordered by id.
    pub fn workers(&self) -> Vec<Worker> {
        self.tracked.values().map(|t| t.worker.clone()).collect()
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            seq: self.seq,
            workers: self.workers(),
        }
    }

    /// Folds in one poll's observations from every source, at wall-clock `now_ms`.
    pub fn update(&mut self, observations: Vec<Observation>, now_ms: u64) -> Delta {
        let mut latest: BTreeMap<String, Observation> = BTreeMap::new();
        for obs in dedupe(observations) {
            match latest.get(&obs.id) {
                Some(existing) if existing.source >= obs.source => {}
                _ => {
                    latest.insert(obs.id.clone(), obs);
                }
            }
        }

        let mut delta = Delta::default();

        for (id, obs) in latest.iter() {
            let Some(tracked) = self.tracked.get_mut(id) else {
                let worker = Worker {
                    observed: obs.clone(),
                    since_ms: now_ms,
                };
                delta.added.push(worker.clone());
                self.tracked.insert(
                    id.clone(),
                    Tracked {
                        worker,
                        pending: None,
                        missing_since: None,
                    },
                );
                continue;
            };
            tracked.missing_since = None;

            let mut changed = false;
            let published = tracked.worker.observed.status;
            if obs.status == published {
                tracked.pending = None;
            } else {
                match tracked.pending {
                    Some((status, first_seen)) if status == obs.status => {
                        if now_ms.saturating_sub(first_seen) >= self.hysteresis_ms {
                            tracked.worker.observed.status = status;
                            tracked.worker.since_ms = first_seen;
                            tracked.pending = None;
                            changed = true;
                        }
                    }
                    _ => tracked.pending = Some((obs.status, now_ms)),
                }
            }

            let mut next = obs.clone();
            next.status = tracked.worker.observed.status;
            if next != tracked.worker.observed {
                tracked.worker.observed = next;
                changed = true;
            }
            if changed {
                delta.updated.push(tracked.worker.clone());
            }
        }

        let hysteresis = self.hysteresis_ms;
        self.tracked.retain(|id, tracked| {
            if latest.contains_key(id) {
                return true;
            }
            let since = *tracked.missing_since.get_or_insert(now_ms);
            if now_ms.saturating_sub(since) >= hysteresis {
                delta.removed.push(id.clone());
                false
            } else {
                true
            }
        });

        if !delta.is_empty() {
            self.seq += 1;
            delta.seq = self.seq;
        }
        delta
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::{AgentKind, SourceKind};

    fn obs(id: &str, status: WorkerStatus) -> Observation {
        Observation {
            id: id.into(),
            host: "windows".into(),
            kind: AgentKind::Claude,
            source: SourceKind::Herdr,
            cwd: Some("/repo".into()),
            repo: None,
            title: Some("task".into()),
            status,
            completions: 0,
            focused: false,
            pid: None,
            office: None,
        }
    }

    use WorkerStatus::*;

    #[test]
    fn new_workers_are_added_immediately() {
        let mut m = Merger::default();
        let d = m.update(vec![obs("a", Working)], 1_000);
        assert_eq!(d.added.len(), 1);
        assert_eq!(d.added[0].since_ms, 1_000);
        assert!(m.update(vec![obs("a", Working)], 2_000).is_empty());
    }

    #[test]
    fn status_changes_wait_out_the_hysteresis() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        assert!(m.update(vec![obs("a", Idle)], 1_000).is_empty());
        assert!(m.update(vec![obs("a", Idle)], 2_000).is_empty());
        let d = m.update(vec![obs("a", Idle)], 2_500);
        assert_eq!(d.updated.len(), 1);
        assert_eq!(d.updated[0].observed.status, Idle);
        assert_eq!(
            d.updated[0].since_ms, 1_000,
            "since is when the change began"
        );
    }

    #[test]
    fn flicker_never_publishes() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        for (t, s) in [
            (1_000, Idle),
            (2_000, Working),
            (3_000, Done),
            (4_000, Working),
        ] {
            assert!(
                m.update(vec![obs("a", s)], t).is_empty(),
                "published at {t}"
            );
        }
        assert_eq!(m.workers()[0].observed.status, Working);
    }

    #[test]
    fn a_different_pending_status_restarts_the_clock() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        m.update(vec![obs("a", Idle)], 1_000);
        m.update(vec![obs("a", Done)], 2_000);
        assert!(m.update(vec![obs("a", Done)], 3_000).is_empty());
        assert_eq!(
            m.update(vec![obs("a", Done)], 3_500).updated[0]
                .observed
                .status,
            Done
        );
    }

    #[test]
    fn other_fields_publish_at_once() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        let mut next = obs("a", Working);
        next.title = Some("new task".into());
        next.completions = 1;
        let d = m.update(vec![next], 1_000);
        assert_eq!(d.updated.len(), 1);
        assert_eq!(d.updated[0].observed.title.as_deref(), Some("new task"));
        assert_eq!(d.updated[0].since_ms, 0, "status did not change");
    }

    #[test]
    fn field_change_during_pending_status_keeps_the_old_status() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        let mut next = obs("a", Idle);
        next.focused = true;
        let d = m.update(vec![next], 500);
        assert_eq!(d.updated[0].observed.status, Working);
        assert!(d.updated[0].observed.focused);
    }

    #[test]
    fn missing_workers_are_removed_after_the_hysteresis() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working), obs("b", Working)], 0);
        assert!(m.update(vec![obs("a", Working)], 1_000).is_empty());
        assert_eq!(m.workers().len(), 2);
        let d = m.update(vec![obs("a", Working)], 2_500);
        assert_eq!(d.removed, vec!["b".to_owned()]);
        assert_eq!(m.workers().len(), 1);
    }

    #[test]
    fn seq_counts_non_empty_deltas() {
        let mut m = Merger::default();
        assert_eq!(m.update(vec![obs("a", Working)], 0).seq, 1);
        assert_eq!(
            m.update(vec![obs("a", Working)], 100).seq,
            0,
            "empty deltas carry no seq"
        );
        assert_eq!(
            m.update(vec![obs("b", Working), obs("a", Working)], 200)
                .seq,
            2
        );
        let snap = m.snapshot();
        assert_eq!(snap.seq, 2);
        assert_eq!(snap.workers.len(), 2);
    }

    #[test]
    fn a_worker_that_returns_in_time_is_kept() {
        let mut m = Merger::default();
        m.update(vec![obs("a", Working)], 0);
        m.update(vec![], 1_000);
        assert!(m.update(vec![obs("a", Working)], 2_000).is_empty());
        assert!(
            m.update(vec![], 3_000).is_empty(),
            "missing clock restarted"
        );
    }

    fn seen(
        id: &str,
        source: SourceKind,
        kind: AgentKind,
        host: &str,
        cwd: Option<&str>,
        pid: Option<u32>,
    ) -> Observation {
        Observation {
            id: id.into(),
            host: host.into(),
            kind,
            source,
            cwd: cwd.map(Into::into),
            pid,
            ..obs(id, Working)
        }
    }

    fn ids(observations: &[Observation]) -> Vec<&str> {
        let mut ids: Vec<&str> = observations.iter().map(|o| o.id.as_str()).collect();
        ids.sort();
        ids
    }

    use AgentKind::{Claude, Kiro};
    use SourceKind::{ClaudeTranscript, Herdr};

    const WSL: &str = "wsl:Ubuntu";

    #[test]
    fn herdr_wins_over_transcripts_in_the_same_cwd() {
        let kept = dedupe(vec![
            seen(
                "claude:1",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r/a"),
                Some(10),
            ),
            seen("herdr:1", Herdr, Claude, WSL, Some("/r/a/"), None),
            seen(
                "kiro:1",
                SourceKind::Kiro,
                Kiro,
                WSL,
                Some("/r/a"),
                Some(11),
            ),
            seen("herdr:2", Herdr, Kiro, WSL, Some("/r/a"), None),
        ]);
        assert_eq!(ids(&kept), vec!["herdr:1", "herdr:2"]);
    }

    #[test]
    fn kiro_wins_over_claude_transcripts() {
        let kept = dedupe(vec![
            seen("claude:1", ClaudeTranscript, Kiro, WSL, Some("/r"), None),
            seen("kiro:1", SourceKind::Kiro, Kiro, WSL, Some("/r"), Some(5)),
        ]);
        assert_eq!(ids(&kept), vec!["kiro:1"]);
    }

    #[test]
    fn different_hosts_kinds_or_cwds_are_different_agents() {
        let kept = dedupe(vec![
            seen("herdr:1", Herdr, Claude, WSL, Some("/r"), None),
            seen(
                "claude:win",
                ClaudeTranscript,
                Claude,
                "windows",
                Some("/r"),
                None,
            ),
            seen("kiro:1", SourceKind::Kiro, Kiro, WSL, Some("/r"), None),
            seen(
                "claude:other",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r/sub"),
                None,
            ),
            seen("claude:nocwd", ClaudeTranscript, Claude, WSL, None, None),
        ]);
        assert_eq!(kept.len(), 5);
    }

    #[test]
    fn matching_is_one_to_one() {
        let kept = dedupe(vec![
            seen(
                "claude:b",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r"),
                Some(2),
            ),
            seen("herdr:1", Herdr, Claude, WSL, Some("/r"), None),
            seen(
                "claude:a",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r"),
                Some(1),
            ),
        ]);
        assert_eq!(ids(&kept), vec!["claude:b", "herdr:1"], "ties go by id");
    }

    #[test]
    fn known_pids_must_agree() {
        let high = |pid| {
            seen(
                "kiro:1",
                SourceKind::Kiro,
                Claude,
                WSL,
                Some("/r"),
                Some(pid),
            )
        };
        let low = seen(
            "claude:1",
            ClaudeTranscript,
            Claude,
            WSL,
            Some("/r"),
            Some(7),
        );
        assert_eq!(dedupe(vec![high(7), low.clone()]).len(), 1);
        assert_eq!(dedupe(vec![high(8), low]).len(), 2);
    }

    #[test]
    fn same_pid_is_matched_before_unknown_pid() {
        let kept = dedupe(vec![
            seen("kiro:a", SourceKind::Kiro, Claude, WSL, Some("/r"), None),
            seen("kiro:b", SourceKind::Kiro, Claude, WSL, Some("/r"), Some(9)),
            seen(
                "claude:1",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r"),
                Some(9),
            ),
            seen(
                "claude:2",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/r"),
                Some(3),
            ),
        ]);
        assert_eq!(ids(&kept), vec!["kiro:a", "kiro:b"]);
    }

    #[test]
    fn windows_paths_ignore_case_and_separators() {
        let kept = dedupe(vec![
            seen(
                "herdr:1",
                Herdr,
                Claude,
                "windows",
                Some(r"C:\Users\dev\Office\"),
                None,
            ),
            seen(
                "claude:1",
                ClaudeTranscript,
                Claude,
                "windows",
                Some("c:/users/dev/office"),
                Some(4),
            ),
        ]);
        assert_eq!(ids(&kept), vec!["herdr:1"]);
        let kept = dedupe(vec![
            seen(
                "herdr:1",
                Herdr,
                Claude,
                WSL,
                Some("/home/dev/Office"),
                None,
            ),
            seen(
                "claude:1",
                ClaudeTranscript,
                Claude,
                WSL,
                Some("/home/dev/office"),
                None,
            ),
        ]);
        assert_eq!(kept.len(), 2, "linux paths are case-sensitive");
    }

    #[test]
    fn update_publishes_only_the_winner() {
        let mut m = Merger::default();
        let d = m.update(
            vec![
                seen(
                    "claude:1",
                    ClaudeTranscript,
                    Claude,
                    WSL,
                    Some("/r"),
                    Some(1),
                ),
                seen("herdr:1", Herdr, Claude, WSL, Some("/r"), None),
            ],
            0,
        );
        assert_eq!(d.added.len(), 1);
        assert_eq!(d.added[0].observed.id, "herdr:1");
    }

    #[test]
    fn higher_priority_source_wins_duplicates() {
        let mut m = Merger::default();
        let mut fake = obs("a", Idle);
        fake.source = SourceKind::Fake;
        let d = m.update(vec![fake.clone(), obs("a", Working), fake], 0);
        assert_eq!(d.added.len(), 1);
        assert_eq!(d.added[0].observed.source, SourceKind::Herdr);
        assert_eq!(d.added[0].observed.status, Working);
    }

    /// Polls every real source on every host and prints what dedupe keeps. Run
    /// with `cargo test live_dedupe -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "polls real sources on this machine"]
    async fn live_dedupe() {
        use crate::sources::Source;
        use crate::sources::claude::ClaudeSource;
        use crate::sources::herdr::HerdrSource;
        use crate::sources::kiro::KiroSource;

        let sources: Vec<Box<dyn Source>> = vec![
            Box::new(HerdrSource::new()),
            Box::new(KiroSource::new()),
            Box::new(ClaudeSource::new()),
        ];
        let mut all = Vec::new();
        for host in crate::sources::host::discover().await {
            for source in &sources {
                match source.poll(&host).await {
                    Ok(obs) => {
                        println!("{host} {}: {}", source.name(), obs.len());
                        all.extend(obs);
                    }
                    Err(err) => println!("{host} {}: error {err:#}", source.name()),
                }
            }
        }
        let total = all.len();
        let kept = dedupe(all);
        let mut by_source: BTreeMap<String, usize> = BTreeMap::new();
        kept.iter()
            .for_each(|o| *by_source.entry(format!("{:?}", o.source)).or_default() += 1);
        println!(
            "{total} observations, {} after dedupe {by_source:?}",
            kept.len()
        );
    }
}
