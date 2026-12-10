import { describe, expect, it } from 'vitest';
import { emptyTally, localDate, trophiesFor, updateTally, type TallyState } from './tally';
import type { Worker } from './types';

const w = (id: string, completions: number): Worker => ({
  id,
  host: 'windows',
  kind: 'claude',
  source: 'herdr',
  cwd: null,
  repo: null,
  title: null,
  status: 'working',
  completions,
  focused: false,
  sinceMs: 0,
});

const morning = new Date(2026, 11, 10, 9);
const noon = new Date(2026, 11, 10, 12);

function run(steps: Worker[][], at = noon): { state: TallyState; total: number } {
  let state = emptyTally(localDate(morning));
  let total = 0;
  for (const workers of steps) ({ state, total } = updateTally(state, workers, at));
  return { state, total };
}

describe('updateTally', () => {
  it('counts only what happens after a worker is first seen', () => {
    expect(run([[w('a', 40)]]).total).toBe(0);
    expect(run([[w('a', 40)], [w('a', 43)]]).total).toBe(3);
  });

  it('sums across workers', () => {
    expect(run([[w('a', 1), w('b', 7)], [w('a', 2), w('b', 9)]]).total).toBe(3);
  });

  it('keeps the work of workers who leave', () => {
    expect(run([[w('a', 1), w('b', 0)], [w('a', 3), w('b', 1)], [w('b', 2)]]).total).toBe(4);
  });

  it('survives a counter restart', () => {
    expect(run([[w('a', 10)], [w('a', 12)], [w('a', 0)], [w('a', 1)]]).total).toBe(3);
  });

  it('starts over on a new day', () => {
    const { state } = run([[w('a', 1)], [w('a', 5)]]);
    const next = updateTally(state, [w('a', 6)], new Date(2026, 11, 11, 8));
    expect(next.total).toBe(0);
    expect(next.state.date).toBe('2026-12-11');
  });
});

describe('trophiesFor', () => {
  it('awards tiers by total', () => {
    expect(trophiesFor(0)).toEqual([]);
    expect(trophiesFor(5)).toEqual(['bronze']);
    expect(trophiesFor(31)).toEqual(['bronze', 'silver', 'gold']);
  });
});
