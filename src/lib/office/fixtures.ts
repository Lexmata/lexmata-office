import { STAND_Z } from '../anim/poses';
import { DESKS, type Pod } from './layout';

export type Point = [x: number, z: number];

/** An axis-aligned footprint on the floor. */
export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Width (along x) of the break room beside the office. */
export const BREAK_W = 4.6;
/** Depth (along z) of the break room, from the back wall. */
export const BREAK_D = 6.5;
/** The half-wall between the office and the break room: its thickness and height. */
export const PARTITION = { thick: 0.12, height: 1.05 } as const;
/** Ping-pong table: length (x), width (z) and top height, at chibi scale. */
export const TABLE = { length: 1.9, width: 1.05, height: 0.62 } as const;

/** The places in the break room an agent can go to; one agent each. */
export const VENUES = ['pingpongL', 'pingpongR', 'coffee', 'fridge'] as const;
export type Venue = (typeof VENUES)[number];

/**
 * The break room, to the right (+x) of an office of `size`: it shares the
 * back wall and is entered through a doorway in the half-wall between them.
 */
export function breakRoom(size: number) {
  const half = size / 2;
  const x0 = half;
  const x1 = half + BREAK_W;
  const z0 = -half;
  const z1 = -half + BREAK_D;
  const doorway: [number, number] = [z1 - 1.75, z1 - 0.7];
  const table: Point = [x0 + BREAK_W / 2, z0 + 4.0];
  const coffee: Point = [x0 + 1.0, z0 + 0.3];
  const fridge: Point = [x1 - 0.55, z0 + 0.42];
  const reach = TABLE.length / 2 + 0.42;
  return {
    area: { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } as Rect,
    /** The doorway in the half-wall, as a z range at x = x0. */
    doorway,
    /** The counter along the back wall, with the coffee machine on it. */
    counter: { minX: x0 + 0.45, maxX: x0 + 2.85, minZ: z0, maxZ: z0 + 0.6 } as Rect,
    coffee,
    fridge,
    table,
    /** Where an agent stands for each venue, and the way they face there. */
    spots: {
      pingpongL: { spot: [table[0] - reach, table[1]] as Point, yaw: Math.PI / 2 },
      pingpongR: { spot: [table[0] + reach, table[1]] as Point, yaw: -Math.PI / 2 },
      coffee: { spot: [coffee[0], z0 + 1.05] as Point, yaw: Math.PI },
      fridge: { spot: [fridge[0] - 0.1, z0 + 1.3] as Point, yaw: Math.PI },
    } satisfies Record<Venue, { spot: Point; yaw: number }>,
  };
}

/** The floor walkers may use: the office square plus the break room. */
export function floorAreas(size: number): Rect[] {
  const half = size / 2;
  return [{ minX: -half, maxX: half, minZ: -half, maxZ: half }, breakRoom(size).area];
}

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

  // The break room: its half-wall (either side of the doorway), counter, fridge and table.
  const b = breakRoom(size);
  const t = PARTITION.thick / 2;
  rects.push(
    { minX: b.area.minX - t, maxX: b.area.minX + t, minZ: b.area.minZ, maxZ: b.doorway[0] },
    { minX: b.area.minX - t, maxX: b.area.minX + t, minZ: b.doorway[1], maxZ: b.area.maxZ },
    b.counter,
    { minX: b.fridge[0] - 0.4, maxX: b.fridge[0] + 0.4, minZ: b.area.minZ, maxZ: b.fridge[1] + 0.38 },
    {
      minX: b.table[0] - TABLE.length / 2,
      maxX: b.table[0] + TABLE.length / 2,
      minZ: b.table[1] - TABLE.width / 2,
      maxZ: b.table[1] + TABLE.width / 2,
    },
  );
  return rects;
}
