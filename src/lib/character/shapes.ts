import { Color, Euler, Quaternion, Vector2, Vector3 } from 'three';
import type { Vec3 } from './rig';

/** Euler angles with an explicit order, accepted by Threlte's `rotation` prop. */
export type OrderedEuler = [number, number, number, 'YXZ'];

/**
 * A point on the front of a sphere centred at the origin, with a rotation that
 * points the local +z axis outward. Used to stick features onto the head.
 */
export function onSphere(
  radius: number,
  x: number,
  y: number,
  lift = 0,
): { position: Vec3; rotation: OrderedEuler } {
  const z = Math.sqrt(Math.max(radius * radius - x * x - y * y, 0));
  const yaw = Math.atan2(x, z);
  const pitch = -Math.asin(Math.min(Math.max(y / radius, -1), 1));
  const out = new Vector3(x, y, z).normalize().multiplyScalar(lift);
  return { position: [x + out.x, y + out.y, z + out.z], rotation: [pitch, yaw, 0, 'YXZ'] };
}

/**
 * Placement for a Y-aligned mesh (capsule, cylinder) spanning from `a` to `b`.
 * Returns the midpoint, the rotation that aligns +y with a→b, and the length.
 */
export function span(a: Vec3, b: Vec3): { position: Vec3; rotation: Vec3; length: number } {
  const from = new Vector3(...a);
  const dir = new Vector3(...b).sub(from);
  const length = dir.length();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  const e = new Euler().setFromQuaternion(q);
  const mid = from.addScaledVector(dir, length / 2);
  return { position: [mid.x, mid.y, mid.z], rotation: [e.x, e.y, e.z], length };
}

/** Lathe profile of the torso, from the hips (y = -0.17) to the neck (y = 0.17). */
const TORSO: readonly [number, number][] = [
  [0, -0.17],
  [0.11, -0.165],
  [0.142, -0.125],
  [0.15, -0.05],
  [0.146, 0.04],
  [0.136, 0.105],
  [0.104, 0.148],
  [0.05, 0.168],
  [0.0, 0.172],
];

/** Torso profile with its radius grown by `grow`, for layered clothing. */
export function torsoProfile(grow = 1): Vector2[] {
  return TORSO.map(([r, y]) => new Vector2(r * grow, y));
}

/** Depth squash applied to every torso layer, so the body is oval in plan. */
export const TORSO_DEPTH = 0.82;

/** Front surface z of a torso layer at its widest. */
export function torsoFront(grow = 1): number {
  return 0.15 * grow * TORSO_DEPTH;
}

/** Points spread evenly over a unit sphere (golden-angle spiral). */
export function fibonacciSphere(count: number): Vec3[] {
  const points: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const theta = golden * i;
    points.push([Math.cos(theta) * r, y, Math.sin(theta) * r]);
  }
  return points;
}

/** A colour scaled toward black, as a hex string. */
export function shade(color: string, factor: number): string {
  return `#${new Color(color).multiplyScalar(factor).getHexString()}`;
}
