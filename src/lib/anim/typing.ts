import { noise1 } from './procedural';

/** Keystrokes per second (both hands together) while in a burst. */
export const TAPS_PER_SEC = 4.2;

export type TypingBeat = {
  /** How far each hand is lifted off the keys, 0 (pressing) to 1 (up). */
  left: number;
  right: number;
  /** 1 mid-burst, 0 during a thinking pause; eases between. */
  burst: number;
  /** A tiny nod with each keystroke, 0 to 1. */
  nod: number;
};

/** Typing comes in bursts of a few seconds, with short pauses to think. */
function burstAt(t: number, seed: number): number {
  const n = noise1(t * 0.45 + seed * 1.7);
  // Mostly typing; pauses when the noise dips.
  return Math.min(1, Math.max(0, (n + 0.45) * 3));
}

/**
 * The hands' rhythm for a worker typing, at time `t` (seconds), seeded so
 * neighbours don't type in step. The hands alternate, with a little jitter in
 * each stroke. Pure, so the sprite and the key pops agree without sharing state.
 */
export function typingBeat(t: number, seed: number): TypingBeat {
  const burst = burstAt(t, seed);
  const phase = t * TAPS_PER_SEC * Math.PI + seed;
  // A sharp tap: quick down onto the key, slower lift.
  const stroke = (p: number) => Math.max(0, Math.sin(p)) ** 0.6;
  const jitter = 0.75 + 0.25 * noise1(t * 3 + seed);
  const left = stroke(phase) * jitter * burst;
  const right = stroke(phase + Math.PI) * jitter * burst;
  return { left, right, burst, nod: Math.max(left, right) * burst };
}

/**
 * Keystrokes that landed between `from` and `to` (seconds), as the side that
 * pressed: one per half-turn of the rhythm, during bursts only.
 */
export function keystrokes(from: number, to: number, seed: number): ('left' | 'right')[] {
  const out: ('left' | 'right')[] = [];
  const at = (t: number) => (t * TAPS_PER_SEC * Math.PI + seed) / Math.PI;
  for (let k = Math.ceil(at(from)); k <= at(to) && k - at(from) < 4096; k++) {
    // Each hand presses at the bottom of its stroke: half-turns from the phase origin.
    const t = (k * Math.PI - seed) / (TAPS_PER_SEC * Math.PI);
    if (t <= from || burstAt(t, seed) < 0.5) continue;
    out.push(k % 2 === 0 ? 'left' : 'right');
  }
  return out;
}
