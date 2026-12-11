import { describe, expect, it } from 'vitest';
import { TAPS_PER_SEC, keystrokes, typingBeat } from './typing';

describe('typing rhythm', () => {
  it('alternates the hands', () => {
    // Over a second, each hand is up while the other is down at some point.
    let leftOnly = false;
    let rightOnly = false;
    for (let t = 0; t < 4; t += 0.01) {
      const b = typingBeat(t, 3);
      if (b.left > 0.3 && b.right === 0) leftOnly = true;
      if (b.right > 0.3 && b.left === 0) rightOnly = true;
    }
    expect(leftOnly && rightOnly).toBe(true);
  });

  it('keeps every value in range', () => {
    for (let t = 0; t < 30; t += 0.037) {
      const b = typingBeat(t, 11);
      for (const v of [b.left, b.right, b.burst, b.nod]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('pauses now and then to think', () => {
    let paused = 0;
    for (let t = 0; t < 120; t += 0.1) if (typingBeat(t, 5).burst === 0) paused++;
    expect(paused).toBeGreaterThan(0);
    expect(paused).toBeLessThan(1200 * 0.6);
  });

  it('counts keystrokes at the typing rate, alternating sides', () => {
    const strokes = keystrokes(0, 60, 7);
    // Two strokes per cycle at most; bursts take some away.
    expect(strokes.length).toBeLessThanOrEqual(Math.ceil(60 * TAPS_PER_SEC) + 1);
    expect(strokes.length).toBeGreaterThan(60 * TAPS_PER_SEC * 0.3);
    expect(new Set(strokes)).toEqual(new Set(['left', 'right']));
  });

  it('splits keystrokes cleanly across frames', () => {
    const whole = keystrokes(10, 12, 2).length;
    let pieces = 0;
    for (let t = 10; t < 12 - 1e-9; t += 1 / 60) pieces += keystrokes(t, Math.min(12, t + 1 / 60), 2).length;
    expect(pieces).toBe(whole);
  });
});
