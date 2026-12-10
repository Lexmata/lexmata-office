import type { PoseName } from '../anim/poses';
import { fnv1a } from '../character/prng';
import { kindClass, type KindClass } from '../character/dna';

/** Frames in every sprite sheet, in grid order (see scripts/sprites/build.mjs). */
export const FRAMES = [
  'typing', 'leanBack', 'stretch', 'handRaised',
  'headDown', 'standing', 'cheer', 'walk',
  'backTyping', 'backWalk', 'backStanding', 'backLeanBack',
] as const;
export type FrameName = (typeof FRAMES)[number];

/** Frames drawn sitting: they rest on the chair rather than the floor. */
export const SEATED_FRAMES: ReadonlySet<FrameName> = new Set([
  'typing', 'leanBack', 'stretch', 'handRaised', 'headDown', 'backTyping', 'backLeanBack',
]);

const FRONT: Record<PoseName, FrameName> = {
  typing: 'typing',
  seated: 'leanBack',
  leanBack: 'leanBack',
  stretch: 'stretch',
  handRaised: 'handRaised',
  headDown: 'headDown',
  standing: 'standing',
  cheer: 'cheer',
  walk: 'walk',
};

const BACK: Record<PoseName, FrameName> = {
  typing: 'backTyping',
  seated: 'backLeanBack',
  leanBack: 'backLeanBack',
  stretch: 'backLeanBack',
  handRaised: 'backLeanBack',
  headDown: 'backTyping',
  standing: 'backStanding',
  cheer: 'backStanding',
  walk: 'backWalk',
};

/**
 * Which way a sprite is seen. The character faces `yaw` (radians, 0 = +z);
 * the camera sits at horizontal angle `cameraAzimuth` from it (atan2(dx, dz)).
 * Front frames are drawn turned toward the viewer's left, so they are mirrored
 * when the character faces screen-right.
 */
export function spriteView(yaw: number, cameraAzimuth: number): { back: boolean; flip: boolean } {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const toCamera = fx * Math.sin(cameraAzimuth) + fz * Math.cos(cameraAzimuth);
  // Screen-right on the floor, for a camera looking from `cameraAzimuth` toward the character.
  const right = fx * Math.cos(cameraAzimuth) - fz * Math.sin(cameraAzimuth);
  const back = toCamera < -0.05;
  return { back, flip: back ? right < 0 : right > 0 };
}

export function frameFor(pose: PoseName, back: boolean): FrameName {
  return (back ? BACK : FRONT)[pose];
}

export type CastEntry = { id: string; kind: KindClass; name: string };

/**
 * The cast member who plays a worker: stable for a seed, from the worker's own
 * kind when the cast has any, else from everyone.
 */
export function castFor(cast: readonly CastEntry[], seed: string, kind: string): CastEntry | null {
  if (cast.length === 0) return null;
  const own = cast.filter((c) => c.kind === kindClass(kind));
  const pool = own.length > 0 ? own : cast;
  return pool[fnv1a(`${kindClass(kind)}|${seed}`) % pool.length]!;
}
