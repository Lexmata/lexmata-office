import { describe, expect, it } from 'vitest';
import {
  BLINK_SECS,
  angleDelta,
  blink,
  damp,
  forwardKinematics,
  noise1,
  spring,
  stepSpring,
  twoBoneIk,
} from './procedural';

describe('twoBoneIk', () => {
  it('reaches targets inside the arm span', () => {
    for (const [f, u] of [
      [0.15, -0.05],
      [0.2, 0.05],
      [0.1, -0.15],
    ] as const) {
      const { shoulder, elbow } = twoBoneIk(f, u, 0.13, 0.14);
      const end = forwardKinematics(shoulder, elbow, 0.13, 0.14);
      expect(end.forward).toBeCloseTo(f, 4);
      expect(end.up).toBeCloseTo(u, 4);
      expect(elbow).toBeGreaterThanOrEqual(0);
    }
  });

  it('points straight at targets out of reach', () => {
    const { shoulder, elbow } = twoBoneIk(1, 0, 0.13, 0.14);
    expect(shoulder).toBeCloseTo(Math.PI / 2, 1);
    expect(elbow).toBeCloseTo(0, 1);
  });
});

describe('springs and smoothing', () => {
  it('settles a spring on its target', () => {
    const s = spring(0);
    for (let i = 0; i < 240; i++) stepSpring(s, 1, 1 / 60);
    expect(s.x).toBeCloseTo(1, 3);
  });

  it('stays stable with a huge frame', () => {
    const s = spring(0);
    stepSpring(s, 1, 2);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x - 1)).toBeLessThan(0.1);
  });

  it('damps the same way at different frame rates', () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 30; i++) a = damp(a, 1, 5, 1 / 30);
    for (let i = 0; i < 120; i++) b = damp(b, 1, 5, 1 / 120);
    expect(a).toBeCloseTo(b, 6);
  });

  it('takes the short way round angles', () => {
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6, 6);
    expect(angleDelta(0, 1)).toBeCloseTo(1, 6);
  });
});

describe('noise and blinks', () => {
  it('keeps noise in range and continuous', () => {
    for (let t = 0; t < 50; t += 0.37) {
      expect(Math.abs(noise1(t))).toBeLessThanOrEqual(1);
      expect(Math.abs(noise1(t + 0.001) - noise1(t))).toBeLessThan(0.01);
    }
  });

  it('blinks briefly, once every few seconds', () => {
    let closedFrames = 0;
    let blinks = 0;
    let wasClosed = false;
    for (let t = 0; t < 60; t += 1 / 120) {
      const closed = blink(t, 7) > 0.5;
      if (closed) closedFrames++;
      if (closed && !wasClosed) blinks++;
      wasClosed = closed;
    }
    expect(blinks).toBeGreaterThanOrEqual(10);
    expect(blinks).toBeLessThanOrEqual(30);
    expect(closedFrames / 120).toBeLessThan(blinks * BLINK_SECS);
  });
});
