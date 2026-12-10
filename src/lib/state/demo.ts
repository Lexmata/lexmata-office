import type { Worker, WorkerStatus } from './types';

/**
 * Browser-only stand-in for the Rust FakeSource, so the office can be checked
 * with plain `pnpm dev` outside Tauri. Mirrors `src-tauri/src/sources/fake.rs`.
 */
const STEP_SECS = 6;
const CYCLE: WorkerStatus[] = ['working', 'working', 'idle', 'done', 'needsInput', 'working', 'error', 'idle'];
const CAST: [repo: string, kind: string, title: string, office?: string][] = [
  ['lexmata-office', 'claude', 'Animating the office'],
  ['lexmata-office', 'kiro', 'Spec review'],
  ['lexmata-office', 'claude', 'Herdr source'],
  ['penguin', 'claude', 'Backup scheduler'],
  ['penguin', 'codex', 'Flaky test hunt'],
  ['corevpn', 'opencode', 'Route table cleanup', 'studio'],
  ['corevpn', 'kiro', 'Tunnel handshake'],
  ['corevpn', 'claude', 'Release notes'],
];

/** The last cast member pops out for a while every minute, to show arrivals and departures. */
const VISITOR_PRESENT_SECS = 40;

export function demoWorkers(nowMs: number): Worker[] {
  const secs = Math.floor(nowMs / 1000);
  const visitorIn = secs % 60 < VISITOR_PRESENT_SECS;
  const cast = visitorIn ? CAST : CAST.slice(0, -1);
  return cast.map(([repo, kind, title, office], i) => {
    const step = Math.floor(secs / STEP_SECS) + i * 3;
    return {
      // A worker in another office on the network, as the LAN sync would show it.
      ...(office ? { office } : {}),
      id: office ? `lan:${office}:fake:local:${i}` : `fake:local:${i}`,
      host: 'local',
      kind,
      source: 'fake',
      cwd: `/fake/${repo}`,
      repo: { root: `/fake/${repo}`, name: repo, branch: i % 2 ? 'feature/fake' : 'develop', worktree: null },
      title,
      status: CYCLE[step % CYCLE.length]!,
      completions: Math.floor(step / CYCLE.length) % 40,
      focused: i === 0,
      sinceMs: (Math.floor(secs / STEP_SECS) * STEP_SECS) * 1000,
    };
  });
}
