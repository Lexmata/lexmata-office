/**
 * Small, pure building blocks for procedural motion: IK, springs, noise,
 * blinks and frame-rate independent smoothing.
 */

/**
 * Two-bone IK in the arm's sagittal plane. The arm hangs along -y from the
 * shoulder; `forward` and `up` give the target relative to the shoulder.
 * Returns the shoulder swing (from hanging, toward forward) and the elbow bend
 * (forearm toward forward), both in radians and non-negative for reachable
 * targets in front. The elbow bends so it points down and back, as when typing.
 */
export function twoBoneIk(forward: number, up: number, upper: number, lower: number): { shoulder: number; elbow: number } {
  const reach = upper + lower;
  const minReach = Math.abs(upper - lower) + 1e-4;
  const d = Math.min(Math.max(Math.hypot(forward, up), minReach), reach * (1 - 1e-6));
  // Angle of the target measured from straight down, toward forward.
  const toTarget = Math.atan2(forward, -up);
  const cosInner = (upper * upper + d * d - lower * lower) / (2 * upper * d);
  const inner = Math.acos(Math.min(1, Math.max(-1, cosInner)));
  const cosElbow = (upper * upper + lower * lower - d * d) / (2 * upper * lower);
  const elbow = Math.PI - Math.acos(Math.min(1, Math.max(-1, cosElbow)));
  return { shoulder: toTarget - inner, elbow };
}

/** Where the end of a two-bone chain lands, for checking {@link twoBoneIk}. */
export function forwardKinematics(shoulder: number, elbow: number, upper: number, lower: number): { forward: number; up: number } {
  const a = shoulder;
  const b = shoulder + elbow;
  return {
    forward: upper * Math.sin(a) + lower * Math.sin(b),
    up: -upper * Math.cos(a) - lower * Math.cos(b),
  };
}

/** A damped spring on one value. */
export type Spring = { x: number; v: number };

export const spring = (x = 0): Spring => ({ x, v: 0 });

/**
 * Advances a damped spring toward `target` by `dt` seconds (semi-implicit
 * Euler, sub-stepped so large frames stay stable). Mutates and returns it.
 */
export function stepSpring(s: Spring, target: number, dt: number, stiffness = 120, damping = 12): Spring {
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const a = stiffness * (target - s.x) - damping * s.v;
    s.v += a * h;
    s.x += s.v * h;
  }
  return s;
}

/** Exponential smoothing factor for a rate (per second), independent of frame rate. */
export const smoothing = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Moves `from` toward `to` by exponential smoothing. */
export const damp = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * smoothing(rate, dt);

/** Shortest signed difference between two angles. */
export function angleDelta(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

export const dampAngle = (from: number, to: number, rate: number, dt: number): number =>
  from + angleDelta(from, to) * smoothing(rate, dt);

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Smooth 1D value noise in [-1, 1]. */
export function noise1(t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
}

/** Blink timeline: eyes close for {@link BLINK_SECS} at seeded 2–6s intervals. */
export const BLINK_SECS = 0.14;

/**
 * Eyelid closure (0 open, 1 shut) for a blink schedule seeded by `seed` at
 * time `t`. Pure, so every frame can ask without keeping state.
 */
export function blink(t: number, seed: number): number {
  // One blink per 4s window, at a seeded offset, so the gaps vary from a blink to ~8s.
  const window = 4;
  const i = Math.floor(t / window);
  const at = i * window + hash(i + seed * 13.7) * (window - BLINK_SECS);
  const dt = t - at;
  if (dt < 0 || dt > BLINK_SECS) return 0;
  // Close fast, open a touch slower.
  const half = BLINK_SECS * 0.4;
  return dt < half ? dt / half : 1 - (dt - half) / (BLINK_SECS - half);
}

/** Breathing: a slow chest scale offset. */
export const breath = (t: number, seed: number): number => Math.sin(t * 1.6 + seed) * 0.018;
