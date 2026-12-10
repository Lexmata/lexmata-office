export type Vec3 = [number, number, number];

export type Side = 'L' | 'R';
export const SIDES: readonly Side[] = ['L', 'R'];

/** +1 for the character's left (+x when facing +z), -1 for the right. */
export const sideSign = (side: Side): 1 | -1 => (side === 'L' ? 1 : -1);

export const CORE_JOINTS = ['root', 'hips', 'spine', 'chest', 'neck', 'head'] as const;
export type CoreJoint = (typeof CORE_JOINTS)[number];

export const LIMB_JOINTS = ['shoulder', 'upperArm', 'forearm', 'hand', 'thigh', 'shin', 'foot'] as const;
export type LimbJoint = (typeof LIMB_JOINTS)[number];

export type JointName = CoreJoint | `${LimbJoint}.${Side}`;

/** Character dimensions in metres-ish scene units (about 1.25 tall). */
export const BODY = {
  headRadius: 0.24,
  /** Head sphere centre above the head joint. */
  headCenterY: 0.22,
} as const;

/** Base, unsided joint data. Limb x offsets are for the left side and mirrored for the right. */
const CORE: Record<CoreJoint, { parent: CoreJoint | null; offset: Vec3; rest: Vec3 }> = {
  root: { parent: null, offset: [0, 0, 0], rest: [0, 0, 0] },
  hips: { parent: 'root', offset: [0, 0.43, 0], rest: [0, 0, 0] },
  spine: { parent: 'hips', offset: [0, 0.04, 0], rest: [0, 0, 0] },
  chest: { parent: 'spine', offset: [0, 0.12, 0], rest: [0, 0, 0] },
  neck: { parent: 'chest', offset: [0, 0.16, 0], rest: [0, 0, 0] },
  head: { parent: 'neck', offset: [0, 0.04, 0], rest: [0, 0, 0] },
};

const LIMB: Record<LimbJoint, { parent: CoreJoint | LimbJoint; offset: Vec3; rest: Vec3 }> = {
  shoulder: { parent: 'chest', offset: [0.165, 0.1, 0], rest: [0, 0, 0.12] },
  upperArm: { parent: 'shoulder', offset: [0, 0, 0], rest: [0, 0, 0] },
  forearm: { parent: 'upperArm', offset: [0, -0.13, 0], rest: [-0.08, 0, 0] },
  hand: { parent: 'forearm', offset: [0, -0.12, 0], rest: [0, 0, 0] },
  thigh: { parent: 'hips', offset: [0.075, -0.03, 0], rest: [0, 0, 0.02] },
  shin: { parent: 'thigh', offset: [0, -0.19, 0], rest: [0, 0, 0] },
  foot: { parent: 'shin', offset: [0, -0.17, 0], rest: [0, 0, 0] },
};

/** Splits `"hand.L"` into `{ base: "hand", side: "L" }`; core joints have no side. */
export function splitJoint(name: JointName): { base: CoreJoint | LimbJoint; side: Side | null } {
  const [base, side] = name.split('.') as [CoreJoint | LimbJoint, Side | undefined];
  return { base, side: side ?? null };
}

function isCore(base: string): base is CoreJoint {
  return (CORE_JOINTS as readonly string[]).includes(base);
}

export const JOINT_NAMES: readonly JointName[] = [
  ...CORE_JOINTS,
  ...SIDES.flatMap((side) => LIMB_JOINTS.map((limb) => `${limb}.${side}` as const)),
];

export function jointParent(name: JointName): JointName | null {
  const { base, side } = splitJoint(name);
  if (isCore(base)) return CORE[base].parent;
  const parent = LIMB[base].parent;
  return isCore(parent) ? parent : `${parent}.${side as Side}`;
}

/** Rest position relative to the parent joint. */
export function jointOffset(name: JointName): Vec3 {
  const { base, side } = splitJoint(name);
  if (isCore(base)) return CORE[base].offset;
  const [x, y, z] = LIMB[base].offset;
  return [x * sideSign(side as Side), y, z];
}

/** Rest rotation (radians, XYZ). Rotations about y and z mirror for the right side. */
export function restRotation(name: JointName): Vec3 {
  const { base, side } = splitJoint(name);
  if (isCore(base)) return CORE[base].rest;
  const [x, y, z] = LIMB[base].rest;
  const s = sideSign(side as Side);
  return [x, y * s, z * s];
}

/** Per-joint rotation deltas added on top of the rest pose. */
export type Pose = Partial<Record<JointName, Vec3>>;

export function jointRotation(name: JointName, pose?: Pose): Vec3 {
  const rest = restRotation(name);
  const delta = pose?.[name];
  return delta ? [rest[0] + delta[0], rest[1] + delta[1], rest[2] + delta[2]] : rest;
}

/** Direct children of every joint, in declaration order. */
export const JOINT_CHILDREN: Readonly<Record<JointName, readonly JointName[]>> = (() => {
  const children = Object.fromEntries(JOINT_NAMES.map((n) => [n, [] as JointName[]])) as Record<
    JointName,
    JointName[]
  >;
  for (const name of JOINT_NAMES) {
    const parent = jointParent(name);
    if (parent) children[parent].push(name);
  }
  return children;
})();

/** Prefix for groups that M4's spring bones animate, e.g. `spring:ponytail`. */
export const SPRING_PREFIX = 'spring:';
