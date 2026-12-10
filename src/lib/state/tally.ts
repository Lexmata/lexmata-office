import type { Worker } from './types';

/** Persisted state of today's completion count. */
export type TallyState = {
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  /** Each worker's completion counter when first seen today. */
  baseline: Record<string, number>;
  /** Each worker's counter when last seen, to bank their work when they leave. */
  last: Record<string, number>;
  /** Completions by workers who have since left. */
  banked: number;
};

export const localDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const emptyTally = (date: string): TallyState => ({ date, baseline: {}, last: {}, banked: 0 });

/**
 * Counts tasks finished today across every worker, from their running
 * completion counters. Counters only count up from when a worker is first
 * seen today; a counter that goes backwards (agent restarted) re-bases.
 * Pure: returns the new state and the total.
 */
export function updateTally(state: TallyState, workers: Iterable<Worker>, now: Date): { state: TallyState; total: number } {
  const date = localDate(now);
  const prev = state.date === date ? state : emptyTally(date);
  const baseline: Record<string, number> = {};
  const last: Record<string, number> = {};
  let banked = prev.banked;
  let live = 0;

  const seen = new Set<string>();
  for (const w of workers) {
    seen.add(w.id);
    let base = prev.baseline[w.id] ?? w.completions;
    const before = prev.last[w.id];
    if (w.completions < base || (before !== undefined && w.completions < before)) {
      // The counter restarted: keep what was done before, count from here.
      if (before !== undefined) banked += Math.max(0, before - base);
      base = w.completions;
    }
    baseline[w.id] = base;
    last[w.id] = w.completions;
    live += w.completions - base;
  }
  for (const [id, value] of Object.entries(prev.last)) {
    if (!seen.has(id)) banked += Math.max(0, value - (prev.baseline[id] ?? value));
  }
  return { state: { date, baseline, last, banked }, total: banked + live };
}

/** Trophy tiers earned for a day's total, lowest first. */
export const TROPHY_TIERS = [
  { at: 5, kind: 'bronze' },
  { at: 15, kind: 'silver' },
  { at: 30, kind: 'gold' },
  { at: 50, kind: 'star' },
] as const;

export type TrophyKind = (typeof TROPHY_TIERS)[number]['kind'];

export const trophiesFor = (total: number): TrophyKind[] =>
  TROPHY_TIERS.filter((t) => total >= t.at).map((t) => t.kind);
