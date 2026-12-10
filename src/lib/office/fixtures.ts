import { STAND_Z } from '../anim/poses';
import { DESKS, type Pod } from './layout';

export type Point = [x: number, z: number];

/** An axis-aligned footprint on the floor. */
export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Shared furniture positions for a room of `size`, so the room and the walkers agree. */
export function fixtures(size: number) {
  const half = size / 2;
  return {
    /** Door in the left (-x) wall: its centre on the wall, and where walkers appear. */
    door: { position: [-half, -half + 2.4] as Point, spawn: [-half + 0.45, -half + 2.4] as Point },
    cooler: { position: [-half + 0.6, 2] as Point, spot: [-half + 1.25, 2] as Point },
    plant: { position: [-half + 0.7, -half + 0.7] as Point },
    /** On the back wall, left of the window. */
    whiteboard: [-half + 2.4, 1.75, -half + 0.13] as [number, number, number],
    /** On the back wall, right of the window. */
    trophies: [half - 1.0, 1.55, -half + 0.25] as [number, number, number],
  };
}

export const DESK_HALF: Point = [0.8, 0.45];

/** Desk `i` of `pod`, in room space: centre and yaw. */
export function deskTransform(pod: Pod, desk: number): { position: [number, number, number]; rotation: number } {
  const d = DESKS[desk]!;
  return {
    position: [pod.position[0] + d.position[0], 0, pod.position[2] + d.position[2]],
    rotation: d.rotation,
  };
}

/** A point in a desk's local frame (chair toward +z), mapped into room space. */
export function deskPoint(pod: Pod, desk: number, local: Point): Point {
  const { position, rotation } = deskTransform(pod, desk);
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const [x, z] = local;
  return [position[0] + x * c + z * s, position[2] - x * s + z * c];
}

/** Where a walker stands behind the chair before sitting down. */
export const standSpot = (pod: Pod, desk: number): Point => deskPoint(pod, desk, [0, STAND_Z]);

/** Footprints walkers route around: every desk of every pod, plus the furniture. */
export function obstacles(pods: readonly Pod[], size: number): Rect[] {
  const rects: Rect[] = [];
  for (const pod of pods) {
    for (let i = 0; i < DESKS.length; i++) {
      const { position } = deskTransform(pod, i);
      // Desks only turn by 0 or pi, so the footprint stays axis-aligned.
      rects.push({
        minX: position[0] - DESK_HALF[0],
        maxX: position[0] + DESK_HALF[0],
        minZ: position[2] - DESK_HALF[1],
        maxZ: position[2] + DESK_HALF[1],
      });
    }
  }
  const f = fixtures(size);
  const box = ([x, z]: Point, r: number): Rect => ({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
  rects.push(box(f.cooler.position, 0.3), box(f.plant.position, 0.35));
  return rects;
}
