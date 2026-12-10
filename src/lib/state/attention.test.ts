import { describe, expect, it } from 'vitest';
import { AttentionTracker, notificationFor } from './attention';
import type { Worker, WorkerStatus } from './types';

const worker = (id: string, status: WorkerStatus, extra: Partial<Worker> = {}): Worker => ({
  id,
  host: 'wsl:Ubuntu',
  kind: 'claude',
  source: 'herdr',
  cwd: '/home/u/Projects/app',
  repo: { root: '/home/u/Projects/app', name: 'app', branch: 'develop', worktree: null },
  title: null,
  status,
  completions: 0,
  focused: false,
  sinceMs: 0,
  ...extra,
});

describe('AttentionTracker', () => {
  it('does not ring for workers already waiting at launch', () => {
    const t = new AttentionTracker();
    expect(t.update([worker('a', 'needsInput')])).toEqual({ fresh: [], count: 1 });
  });

  it('rings once per transition into needsInput', () => {
    const t = new AttentionTracker();
    t.update([worker('a', 'working'), worker('b', 'idle')]);
    const first = t.update([worker('a', 'needsInput'), worker('b', 'idle')]);
    expect(first.fresh.map((w) => w.id)).toEqual(['a']);
    expect(first.count).toBe(1);
    expect(t.update([worker('a', 'needsInput'), worker('b', 'idle')]).fresh).toEqual([]);
    t.update([worker('a', 'working')]);
    expect(t.update([worker('a', 'needsInput')]).fresh).toHaveLength(1);
  });

  it('rings for a newcomer that arrives needing input', () => {
    const t = new AttentionTracker();
    t.update([]);
    expect(t.update([worker('n', 'needsInput')]).fresh).toHaveLength(1);
  });
});

describe('notificationFor', () => {
  it('names the agent, repo and task', () => {
    expect(notificationFor(worker('a', 'needsInput', { title: 'Fix the build' }))).toEqual({
      title: 'Claude needs your input',
      body: 'app: Fix the build',
    });
  });

  it('falls back to the directory name', () => {
    expect(notificationFor(worker('a', 'needsInput', { repo: null, cwd: 'C:\\work\\thing\\' })).body).toBe('thing');
  });
});
