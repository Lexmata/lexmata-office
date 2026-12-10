//! Turns each poll's observations into a steady worker list and deltas.
//!
//! - Dedupe: when two sources report the same id, the higher-priority source wins.
//! - Hysteresis: a status change, or a worker going missing, must persist for
//!   [`HYSTERESIS_MS`] before it is published, so flicker never reaches the scene.
//! - Other field changes (title, branch, focus, completions) publish at once.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::sources::{Observation, Worker, WorkerStatus};

pub const HYSTERESIS_MS: u64 = 1_500;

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
        for obs in observations {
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
}
