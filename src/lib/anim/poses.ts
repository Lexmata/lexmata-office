import type { Pose } from '../character/rig';

/** Seated at a desk, leaning in a little, hands toward the keyboard. */
export const SEATED: Pose = {
  spine: [0.08, 0, 0],
  'thigh.L': [-Math.PI / 2, 0, 0],
  'thigh.R': [-Math.PI / 2, 0, 0],
  'shin.L': [Math.PI / 2, 0, 0],
  'shin.R': [Math.PI / 2, 0, 0],
  'shoulder.L': [-1.05, 0, -0.1],
  'shoulder.R': [-1.05, 0, 0.1],
  'forearm.L': [-0.45, 0, 0],
  'forearm.R': [-0.45, 0, 0],
};

/** Characters at desks are drawn a little larger than in the gallery, to read at office zoom. */
export const OFFICE_SCALE = 1.2;
/** Height of the hips above the floor when sitting on the chair. */
const SEATED_HIPS = 0.56;
/** Standing hip height of the rig at scale 1 (see `rig.ts`). */
const HIPS = 0.43;
/** How far a seated character's root sits above the floor, to rest on the chair. */
export const SEAT_HEIGHT = SEATED_HIPS - HIPS * OFFICE_SCALE;
/** The chair's distance from the desk centre, in desk space. */
export const SEAT_Z = 0.72;
