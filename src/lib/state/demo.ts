import type { Worker, WorkerStatus } from './types';

/**
 * Browser-only stand-in for the Rust FakeSource, so the office can be checked
 * with plain `pnpm dev` outside Tauri. Mirrors `src-tauri/src/sources/fake.rs`.
 */
const STEP_SECS = 6;
const CYCLE: WorkerStatus[] = ['working', 'working', 'idle', 'done', 'needsInput', 'working', 'error', 'idle'];
const CAST: [repo: string, kind: string, title: string][] = [
  ['lexmata-office', 'claude', 'Animating the office'],
  ['lexmata-office', 'kiro', 'Spec review'],
  ['lexmata-office', 'claude', 'Herdr source'],
  ['penguin', 'claude', 'Backup scheduler'],
  ['penguin', 'codex', 'Flaky test hunt'],
  ['corevpn', 'kiro', 'Tunnel handshake'],
  ['corevpn', 'claude', 'Release notes'],
];

export function demoWorkers(nowMs: number): Worker[] {
  const secs = Math.floor(nowMs / 1000);
  return CAST.map(([repo, kind, title], i) => {
    const step = Math.floor(secs / STEP_SECS) + i * 3;
    return {
      id: `fake:local:${i}`,
      host: 'local',
      kind,
      source: 'fake',
      cwd: `/fake/${repo}`,
      repo: { root: `/fake/${repo}`, name: repo, branch: i % 2 ? 'feature/fake' : 'develop', worktree: null },
      title,
      status: CYCLE[step % CYCLE.length]!,
      completions: Math.floor(step / CYCLE.length),
      focused: i === 0,
      sinceMs: (Math.floor(secs / STEP_SECS) * STEP_SECS) * 1000,
    };
  });
}
