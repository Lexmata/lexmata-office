import { JOINT_NAMES, type JointName, type Pose, type Vec3 } from '../character/rig';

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

/** Seated and hunched toward the screen; the arms are placed by IK on top of this. */
export const TYPING: Pose = {
  ...SEATED,
  spine: [0.16, 0, 0],
  chest: [0.06, 0, 0],
  neck: [-0.06, 0, 0],
};

/** Leaning back in the chair, hands resting in the lap. */
export const LEAN_BACK: Pose = {
  ...SEATED,
  spine: [-0.22, 0, 0],
  chest: [-0.06, 0, 0],
  head: [0.1, 0, 0],
  'shoulder.L': [-0.35, 0, -0.18],
  'shoulder.R': [-0.35, 0, 0.18],
  'forearm.L': [-0.9, 0, 0],
  'forearm.R': [-0.9, 0, 0],
};

/** Seated with both arms stretched up overhead. */
export const STRETCH: Pose = {
  ...SEATED,
  spine: [-0.15, 0, 0],
  head: [-0.2, 0, 0],
  'shoulder.L': [-2.9, 0, -0.25],
  'shoulder.R': [-2.9, 0, 0.25],
  'forearm.L': [-0.2, 0, 0],
  'forearm.R': [-0.2, 0, 0],
};

/** Standing upright, arms relaxed. */
export const STANDING: Pose = {
  'shoulder.L': [0, 0, 0.05],
  'shoulder.R': [0, 0, -0.05],
  'forearm.L': [-0.15, 0, 0],
  'forearm.R': [-0.15, 0, 0],
};

/** Standing, both fists up: the "done!" cheer. */
export const CHEER: Pose = {
  spine: [-0.08, 0, 0],
  head: [-0.15, 0, 0],
  'shoulder.L': [-2.6, 0, -0.5],
  'shoulder.R': [-2.6, 0, 0.5],
  'forearm.L': [-0.5, 0, 0],
  'forearm.R': [-0.5, 0, 0],
};

/** Seated, right hand raised high to get attention. The wave is layered on top. */
export const HAND_RAISED: Pose = {
  ...SEATED,
  spine: [0, 0, 0.05],
  head: [-0.12, 0, 0],
  'shoulder.R': [-2.85, 0, 0.35],
  'forearm.R': [-0.25, 0, 0],
  'shoulder.L': [-0.6, 0, -0.1],
  'forearm.L': [-0.7, 0, 0],
};

/** Slumped forward with the head on the desk, arms folded in front. */
export const HEAD_DOWN: Pose = {
  ...SEATED,
  spine: [0.55, 0, 0],
  chest: [0.2, 0, 0],
  neck: [0.2, 0, 0],
  head: [0.25, 0, 0.15],
  'shoulder.L': [-1.5, 0, 0.35],
  'shoulder.R': [-1.5, 0, -0.35],
  'forearm.L': [-1.3, 0, 0],
  'forearm.R': [-1.3, 0, 0],
};

/** Neutral standing base for the walk cycle; `walkPose` swings the limbs on top. */
export const WALK_BASE: Pose = { ...STANDING, spine: [0.06, 0, 0] };

export const POSES = {
  seated: SEATED,
  typing: TYPING,
  leanBack: LEAN_BACK,
  stretch: STRETCH,
  standing: STANDING,
  cheer: CHEER,
  handRaised: HAND_RAISED,
  headDown: HEAD_DOWN,
  walk: WALK_BASE,
} as const satisfies Record<string, Pose>;

export type PoseName = keyof typeof POSES;

/** Whether a pose is meant to be held on the chair (the root sits at seat height). */
export const SEATED_POSES: ReadonlySet<PoseName> = new Set(['seated', 'typing', 'leanBack', 'stretch', 'handRaised', 'headDown']);

const ZERO: Vec3 = [0, 0, 0];

/** One joint's delta in `pose`, or zero. */
export function poseJoint(pose: Pose, joint: JointName): Vec3 {
  return pose[joint] ?? ZERO;
}

/** Linear blend of two poses' deltas, joint by joint. */
export function blendPoses(a: Pose, b: Pose, t: number): Pose {
  const out: Pose = {};
  for (const joint of JOINT_NAMES) {
    const pa = a[joint];
    const pb = b[joint];
    if (!pa && !pb) continue;
    const x = pa ?? ZERO;
    const y = pb ?? ZERO;
    out[joint] = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  }
  return out;
}

/**
 * Leg and arm swing for a walk cycle at `phase` (radians; one step per pi).
 * Returned as deltas on top of {@link WALK_BASE}.
 */
export function walkPose(phase: number, amount = 1): Pose {
  const s = Math.sin(phase) * amount;
  const lift = (x: number) => Math.max(0, x) * amount;
  return {
    'thigh.L': [-0.55 * s, 0, 0],
    'thigh.R': [0.55 * s, 0, 0],
    'shin.L': [0.75 * lift(Math.sin(phase + 1.2)), 0, 0],
    'shin.R': [0.75 * lift(-Math.sin(phase + 1.2)), 0, 0],
    'shoulder.L': [0.45 * s, 0, 0],
    'shoulder.R': [-0.45 * s, 0, 0],
    'forearm.L': [-0.25 * amount, 0, 0],
    'forearm.R': [-0.25 * amount, 0, 0],
    spine: [0, 0.08 * s, 0],
  };
}

/** Vertical bob of the body over a walk cycle: two bumps per stride. */
export function walkBob(phase: number, amount = 1): number {
  return Math.abs(Math.sin(phase)) * 0.035 * amount;
}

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
/** Where a walker stands to get into the chair: beside it, clear of the desk. */
export const STAND_Z = 1.15;
