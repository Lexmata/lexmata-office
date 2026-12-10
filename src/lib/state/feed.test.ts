import { describe, expect, it, vi } from 'vitest';
import { DeltaFeed, applyDelta } from './feed';
import type { Delta, Worker } from './types';

function worker(id: string, status: Worker['status'] = 'working'): Worker {
  return {
    id,
    host: 'windows',
    kind: 'claude',
    source: 'herdr',
    cwd: null,
    repo: null,
    title: null,
    status,
    completions: 0,
    focused: false,
    sinceMs: 0,
  };
}

const delta = (seq: number, parts: Partial<Delta> = {}): Delta => ({
  seq,
  added: [],
  updated: [],
  removed: [],
  ...parts,
});

function harness() {
  const workers = new Map<string, Worker>();
  const resync = vi.fn();
  const feed = new DeltaFeed({
    reset: (list) => {
      workers.clear();
      for (const w of list) workers.set(w.id, w);
    },
    apply: (d) => applyDelta(workers, d),
    resync,
  });
  return { workers, feed, resync };
}

describe('applyDelta', () => {
  it('adds, updates and removes', () => {
    const map = new Map([['a', worker('a')], ['b', worker('b')]]);
    applyDelta(map, delta(1, { added: [worker('c')], updated: [worker('a', 'idle')], removed: ['b'] }));
    expect([...map.keys()].sort()).toEqual(['a', 'c']);
    expect(map.get('a')?.status).toBe('idle');
  });
});

describe('DeltaFeed', () => {
  it('holds deltas until the snapshot, then applies only newer ones', () => {
    const { workers, feed } = harness();
    feed.delta(delta(3, { added: [worker('old')] }));
    feed.delta(delta(5, { added: [worker('new')] }));
    feed.delta(delta(4, { added: [worker('mid')] }));
    feed.snapshot({ seq: 3, workers: [worker('snap')] });
    expect([...workers.keys()].sort()).toEqual(['mid', 'new', 'snap']);
  });

  it('ignores replays and applies the next delta', () => {
    const { workers, feed, resync } = harness();
    feed.snapshot({ seq: 7, workers: [] });
    feed.delta(delta(7, { added: [worker('stale')] }));
    feed.delta(delta(8, { added: [worker('fresh')] }));
    expect([...workers.keys()]).toEqual(['fresh']);
    expect(resync).not.toHaveBeenCalled();
  });

  it('asks for a resync on a gap', () => {
    const { workers, feed, resync } = harness();
    feed.snapshot({ seq: 1, workers: [] });
    feed.delta(delta(3, { added: [worker('x')] }));
    expect(resync).toHaveBeenCalledOnce();
    expect(workers.size).toBe(0);
    feed.snapshot({ seq: 2, workers: [worker('y')] });
    expect([...workers.keys()].sort()).toEqual(['x', 'y']);
  });
});
