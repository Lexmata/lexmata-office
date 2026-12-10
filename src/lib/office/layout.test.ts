import { describe, expect, it } from 'vitest';
import type { Worker } from '../state/types';
import { MIN_ROOM, gridFor, layoutPods, roomSizeFor } from './layout';

let n = 0;
function worker(parts: Partial<Worker> & { root?: string }): Worker {
  const { root, ...rest } = parts;
  n++;
  return {
    id: `herdr:windows:w${n}:p1`,
    host: 'windows',
    kind: 'claude',
    source: 'herdr',
    cwd: root ?? null,
    repo: root ? { root, name: root.split('/').pop()!, branch: 'main', worktree: null } : null,
    title: null,
    status: 'working',
    completions: 0,
    focused: false,
    sinceMs: 0,
    ...rest,
  };
}

describe('layoutPods', () => {
  it('groups workers by repo, sorted by name', () => {
    const pods = layoutPods([
      worker({ root: '/p/zeta' }),
      worker({ root: '/p/alpha' }),
      worker({ root: '/p/zeta' }),
    ]);
    expect(pods.map((p) => [p.name, p.seats.length])).toEqual([
      ['alpha', 1],
      ['zeta', 2],
    ]);
  });

  it('keeps the same repo on different hosts apart', () => {
    const pods = layoutPods([worker({ root: '/p/a' }), worker({ root: '/p/a', host: 'wsl:Ubuntu' })]);
    expect(pods).toHaveLength(2);
  });

  it('splits big repos into pods of four', () => {
    const many = Array.from({ length: 6 }, () => worker({ root: '/p/big' }));
    const pods = layoutPods(many);
    expect(pods.map((p) => p.name)).toEqual(['big', 'big (2)']);
    expect(pods[1]!.seats.map((s) => s.desk)).toEqual([0, 1]);
  });

  it('seeds the first of each kind with the repo and numbers the rest', () => {
    const pods = layoutPods([
      worker({ root: '/p/a' }),
      worker({ root: '/p/a', kind: 'kiro' }),
      worker({ root: '/p/a' }),
    ]);
    expect(pods[0]!.seats.map((s) => [s.worker.kind, s.seed])).toEqual([
      ['claude', '/p/a'],
      ['kiro', '/p/a'],
      ['claude', '/p/a#1'],
    ]);
  });

  it('falls back to the directory, then to elsewhere', () => {
    const pods = layoutPods([worker({ cwd: 'C:\\Users\\dev\\scratch' }), worker({})]);
    expect(pods.map((p) => p.name).sort()).toEqual(['Elsewhere', 'scratch']);
  });

  it('centres the grid on the origin', () => {
    const pods = layoutPods(['/a', '/b', '/c', '/d'].map((root) => worker({ root })));
    const xs = pods.map((p) => p.position[0]);
    const zs = pods.map((p) => p.position[2]);
    expect(xs.reduce((a, b) => a + b)).toBeCloseTo(0);
    expect(zs.reduce((a, b) => a + b)).toBeCloseTo(0);
  });
});

describe('grid and room', () => {
  it('stays roughly square', () => {
    expect(gridFor(0)).toEqual({ cols: 1, rows: 1 });
    expect(gridFor(3)).toEqual({ cols: 2, rows: 2 });
    expect(gridFor(5)).toEqual({ cols: 3, rows: 2 });
  });

  it('grows the room with the pods', () => {
    expect(roomSizeFor(1)).toBe(MIN_ROOM);
    expect(roomSizeFor(9)).toBeGreaterThan(MIN_ROOM);
  });
});

describe('workers from other offices', () => {
  it('get their own pods, after this machine, with their own looks', () => {
    const here = worker({ root: '/src/app' });
    const there = worker({ root: '/src/app', office: 'studio', id: 'lan:studio:herdr:windows:w1:p1' });
    const pods = layoutPods([there, here]);
    expect(pods).toHaveLength(2);
    expect(pods[0]!.office).toBeUndefined();
    expect(pods[1]!.office).toBe('studio');
    expect(pods[0]!.seats[0]!.seed).not.toBe(pods[1]!.seats[0]!.seed);
  });
});
