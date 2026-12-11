import { Group, Object3D, Quaternion, Vector3 } from 'three';
import type { ExpressionName } from './expressions';
import { JOINT_NAMES, SPRING_PREFIX, restRotation, type JointName, type Pose, type Vec3 } from './rig';
import type { Point } from '../office/fixtures';
import type { WorkerStatus } from '../state/types';
import { initial, output, step, type Effect, type Goal, type MachineState, type Output } from './machine';
import { NavGrid } from './nav';
import { POSES, SEAT_HEIGHT, SEATED_POSES, poseJoint, walkBob, walkPose, type PoseName } from './poses';
import { blink, breath, damp, dampAngle, noise1, spring, stepSpring, twoBoneIk, type Spring } from './procedural';

/** Where things are, for one actor, in room space. Supplied fresh each frame by the scene. */
export type Places = {
  /** Behind the chair, where a walker stands before sitting. */
  stand: Point;
  /** The chair itself. */
  seat: Point;
  /** Yaw a seated worker faces (toward the desk). */
  seatYaw: number;
  /** Monitor centre, for the default gaze. */
  monitor: Vec3;
  cooler: Point;
  /** Yaw facing the cooler from its spot. */
  coolerYaw: number;
  /** Inside the room, just through the door. */
  doorIn: Point;
  /** Outside the room, behind the wall. */
  doorOut: Point;
  /** The spot held for this actor in the break room, and the way to face there; absent when none is held. */
  break?: { spot: Point; yaw: number } | null;
};

export type LookTargets = {
  /** A point to glance at now and then: a neighbour's head. */
  neighbour?: Vector3 | null;
  /** The cursor on the floor, if it is near this actor. */
  cursor?: Vector3 | null;
  /** The camera, for "look at me" moments. */
  camera?: Vector3 | null;
};

const WALK_SPEED = 1.15;
/** Distance per walk-cycle half turn (one step). */
const STRIDE = 0.32;
const SIT_SECS = 0.45;
/** Arm segment lengths in rig units: shoulder to elbow, elbow to the middle of the mitten. */
const UPPER_ARM = 0.13;
const LOWER_ARM = 0.17;

type SpringBone = { group: Object3D; rest: Vec3; x: Spring; z: Spring; gravity: number; last: Vector3 | null; vel: Vector3 };

const GRAVITY: Record<string, number> = { ponytail: 0.4, strings: 0.9, keychain: 1, lanyard: 0, bun: 0 };

const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const tmpV = new Vector3();
const tmpV2 = new Vector3();
const tmpQ = new Quaternion();

/**
 * Drives one worker: runs the behaviour machine, walks between places,
 * sits and stands, and writes every joint's rotation each frame from the
 * blended pose plus procedural layers (IK typing, breathing, blinks,
 * look-at, noise, squash and stretch, spring bones).
 */
export class Animator {
  machine: MachineState;
  out: Output;

  /** Position on the floor and facing, in room space. */
  pos: Point;
  yaw: number;
  /** The pose drawn this frame, after walking and sitting overrides. */
  pose: PoseName = 'standing';
  /** 0 standing, 1 seated (eases between). */
  sit = 0;
  /** Waypoints still to walk, ending at the current target. */
  #path: Point[] = [];
  #target: Point | null = null;
  #phase = 0;
  #walkAmount = 0;
  /** Squash and stretch: positive stretches tall. */
  #squash = spring(0);
  #lastPose: string = '';
  /** The chair being sat in (or got out of), fixed while sitting so a layout change doesn't teleport anyone. */
  #chair: { stand: Point; seat: Point; yaw: number } | null = null;
  #current = new Map<JointName, Vec3>();
  #look = { yaw: 0, pitch: 0 };
  #springs: SpringBone[] | null = null;
  #blinkGroups: Object3D[] | null = null;
  #time = 0;

  constructor(
    status: WorkerStatus,
    readonly seed: number,
    places: Places,
    /** True for workers already present when the office opened: they start in their chair. */
    seated: boolean,
    now: number,
  ) {
    this.machine = initial(status, now, seed, seated);
    this.out = output(this.machine, now);
    if (seated) {
      this.pos = [...places.stand];
      this.yaw = places.seatYaw;
      this.sit = 1;
      this.#chair = { stand: [...places.stand], seat: [...places.seat], yaw: places.seatYaw };
    } else {
      this.pos = [...places.doorOut];
      this.yaw = Math.atan2(places.doorIn[0] - places.doorOut[0], places.doorIn[1] - places.doorOut[1]);
    }
    for (const j of JOINT_NAMES) this.#current.set(j, [0, 0, 0]);
  }

  get gone(): boolean {
    return this.machine.mode === 'gone';
  }

  get expression(): ExpressionName {
    return this.out.expression;
  }

  get effects(): Effect[] {
    return this.out.effects;
  }

  /** Walk-cycle phase in radians; one step per pi. */
  get stepPhase(): number {
    return this.#phase;
  }

  get walking(): boolean {
    return this.#path.length > 0;
  }

  /** Forget cached scene objects, e.g. after the character's DNA (and so its meshes) changed. */
  rescan(): void {
    this.#springs = null;
    this.#blinkGroups = null;
  }

  #goalPoint(goal: Goal, places: Places): Point {
    switch (goal) {
      case 'seat':
        return places.stand;
      case 'cooler':
        return places.cooler;
      case 'break':
        // Lost the spot somehow (the room changed): stay by the desk until the break ends.
        return places.break?.spot ?? places.stand;
      case 'door':
        return places.doorOut;
    }
  }

  #route(target: Point, goal: Goal, places: Places, nav: NavGrid): void {
    if (this.#target && this.#target[0] === target[0] && this.#target[1] === target[1]) return;
    this.#target = target;
    const outside = this.pos[0] < places.doorIn[0] - 0.2;
    const from: Point = outside ? places.doorIn : this.pos;
    let path: Point[];
    if (goal === 'door') path = [...nav.path(from, places.doorIn), places.doorOut];
    else path = nav.path(from, target);
    this.#path = outside ? [places.doorIn, ...path] : path;
  }

  /** Walks along the path for one frame. Returns whether the actor moved. */
  #walk(dt: number): boolean {
    let budget = WALK_SPEED * dt;
    let moved = false;
    while (budget > 1e-6 && this.#path.length > 0) {
      const [wx, wz] = this.#path[0]!;
      const dx = wx - this.pos[0];
      const dz = wz - this.pos[1];
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) {
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 10, dt);
        moved = true;
      }
      if (d <= budget) {
        this.pos = [wx, wz];
        this.#path.shift();
        budget -= d;
      } else {
        this.pos = [this.pos[0] + (dx / d) * budget, this.pos[1] + (dz / d) * budget];
        budget = 0;
      }
    }
    if (moved) this.#phase += ((WALK_SPEED * dt) / STRIDE) * Math.PI;
    return moved;
  }

  /**
   * Advances everything by `dt` seconds at clock `now` (seconds) and writes the
   * pose to `joints`. `body` is the actor's root group in room space.
   */
  update(
    dt: number,
    now: number,
    status: WorkerStatus,
    removed: boolean,
    places: Places,
    nav: NavGrid,
    body: Group,
    joints: Partial<Record<JointName, Group>>,
    look: LookTargets,
  ): void {
    this.#time += dt;
    const t = this.#time;

    // Behaviour.
    this.machine = step(this.machine, { now, status, removed, canBreak: !!places.break });
    let out = output(this.machine, now);
    const goal = out.goal;
    const goalPt = this.#goalPoint(goal, places);
    // Cheering happens standing beside the chair; everything else at the desk is seated.
    const sitWanted = goal === 'seat' && out.pose !== 'cheer';
    const chairMoved = this.#chair !== null && dist(this.#chair.stand, places.stand) > 0.01;

    let moving = false;
    if (this.sit > 0 && (!sitWanted || chairMoved)) {
      // Stand up first.
      this.sit = Math.max(0, this.sit - dt / SIT_SECS);
      if (this.sit === 0) {
        this.pos = [...this.#chair!.stand];
        this.#chair = null;
        this.#kick(0.12);
      }
    } else if (this.sit > 0) {
      // Settling into the chair.
      if (this.sit < 1) {
        this.sit = Math.min(1, this.sit + dt / SIT_SECS);
        if (this.sit === 1) {
          this.#kick(-0.14);
          this.machine = step(this.machine, { now, status, removed, arrived: true });
        }
      }
    } else if (dist(this.pos, goalPt) > 0.02) {
      this.#route(goalPt, goal, places, nav);
      moving = this.#walk(dt);
    } else {
      this.#path = [];
      this.#target = null;
      if (sitWanted) {
        this.#chair = { stand: [...places.stand], seat: [...places.seat], yaw: places.seatYaw };
        this.sit = Math.min(1, dt / SIT_SECS);
      } else if (goal !== 'seat' && !this.machine.arrived) {
        this.machine = step(this.machine, { now, status, removed, arrived: true });
      }
    }

    out = output(this.machine, now);
    this.out = out;

    // Place the body.
    const e = this.sit * this.sit * (3 - 2 * this.sit);
    let [x, z] = this.pos;
    if (this.#chair) {
      const { stand, seat, yaw } = this.#chair;
      x = stand[0] + (seat[0] - stand[0]) * e;
      z = stand[1] + (seat[1] - stand[1]) * e;
      this.yaw = dampAngle(this.yaw, yaw, 12, dt);
    } else if (!moving && this.machine.mode === 'cooler' && this.machine.arrived) {
      this.yaw = dampAngle(this.yaw, places.coolerYaw, 6, dt);
    } else if (!moving && this.machine.mode === 'break' && this.machine.arrived && places.break) {
      this.yaw = dampAngle(this.yaw, places.break.yaw, 6, dt);
    } else if (!moving && goal === 'seat') {
      this.yaw = dampAngle(this.yaw, places.seatYaw, 6, dt);
    }
    this.#walkAmount = damp(this.#walkAmount, moving ? 1 : 0, 10, dt);
    const bob = walkBob(this.#phase, this.#walkAmount);
    body.position.set(x, SEAT_HEIGHT * e + bob, z);
    body.rotation.y = this.yaw;

    // Pose: seated pose while (nearly) seated, walk while moving, else what the machine says.
    let poseName = out.pose;
    if (moving) poseName = 'walk';
    else if (this.sit < 1 && SEATED_POSES.has(poseName)) poseName = this.sit > 0.5 ? 'seated' : 'standing';
    if (poseName === 'cheer' && this.#lastPose !== 'cheer') this.#kick(0.25);
    this.#lastPose = poseName;
    this.pose = poseName;

    this.#applyPose(dt, t, POSES[poseName], poseName, joints, places, body, look);
    this.#applySquash(dt, joints);
    this.#applyBlink(t, body);
    this.#applySprings(dt, body);
  }

  #kick(amount: number): void {
    this.#squash.v += amount * 18;
  }

  #applyPose(
    dt: number,
    t: number,
    pose: Pose,
    poseName: string,
    joints: Partial<Record<JointName, Group>>,
    places: Places,
    body: Group,
    look: LookTargets,
  ): void {
    const target = new Map<JointName, Vec3>();
    for (const j of JOINT_NAMES) {
      const p = poseJoint(pose, j);
      target.set(j, [p[0], p[1], p[2]]);
    }
    const add = (j: JointName, d: Vec3) => {
      const v = target.get(j)!;
      v[0] += d[0];
      v[1] += d[1];
      v[2] += d[2];
    };
    const set = (j: JointName, d: Vec3) => target.set(j, d);
    const seed = this.seed;

    if (poseName === 'walk') {
      for (const [j, d] of Object.entries(walkPose(this.#phase, this.#walkAmount)) as [JointName, Vec3][]) add(j, d);
    }

    if (poseName === 'typing') {
      // Hands tap on a keyboard just in front of the lap; IK keeps the elbows natural.
      for (const side of ['L', 'R'] as const) {
        const s = side === 'L' ? 1 : -1;
        const tap = Math.max(0, Math.sin(t * 13 + (side === 'L' ? 0 : Math.PI) + seed)) ** 2;
        const pause = noise1(t * 0.4 + seed + s) > 0.55 ? 0 : 1;
        const { shoulder, elbow } = twoBoneIk(0.2 + noise1(t * 0.7 + s * 3) * 0.015, -0.06 + tap * 0.03 * pause, UPPER_ARM, LOWER_ARM);
        set(`shoulder.${side}`, [-shoulder - restRotation(`shoulder.${side}`)[0], 0, -0.16 * s]);
        set(`forearm.${side}`, [-elbow - restRotation(`forearm.${side}`)[0], 0, 0]);
        set(`hand.${side}`, [0.3, 0, 0]);
      }
      // Lean in now and then.
      add('spine', [Math.max(0, noise1(t * 0.15 + seed)) * 0.12, 0, 0]);
    }

    if (poseName === 'handRaised') {
      // Wave the raised hand.
      add('shoulder.R', [0, 0, Math.sin(t * 7) * 0.22]);
      add('forearm.R', [0, 0, Math.sin(t * 7 + 0.6) * 0.35]);
    }

    if (poseName === 'leanBack') {
      // A slow swivel in the chair.
      add('hips', [0, Math.sin(t * 0.35 + seed) * 0.12, 0]);
    }

    if (poseName === 'cheer') {
      const pump = Math.sin(t * 9) * 0.18;
      add('shoulder.L', [pump, 0, 0]);
      add('shoulder.R', [-pump, 0, 0]);
    }

    // Idle noise everywhere, so nobody is ever perfectly still.
    add('spine', [noise1(t * 0.5 + seed) * 0.02, noise1(t * 0.3 + seed + 9) * 0.03, 0]);
    add('neck', [noise1(t * 0.6 + seed + 4) * 0.03, 0, noise1(t * 0.4 + seed + 7) * 0.03]);

    // Head look-at, on top of the pose.
    const gaze = this.#gazeTarget(t, poseName, places, look);
    let yaw = 0;
    let pitch = 0;
    const head = joints.head;
    if (gaze && head) {
      head.getWorldPosition(tmpV);
      tmpV2.copy(gaze).sub(tmpV);
      body.getWorldQuaternion(tmpQ).invert();
      tmpV2.applyQuaternion(tmpQ);
      yaw = Math.max(-0.9, Math.min(0.9, Math.atan2(tmpV2.x, tmpV2.z)));
      pitch = Math.max(-0.45, Math.min(0.5, Math.atan2(tmpV2.y, Math.hypot(tmpV2.x, tmpV2.z))));
      // Looking behind: don't twist, just turn as far as the neck allows.
      if (tmpV2.z < 0) pitch *= 0.5;
    }
    this.#look.yaw = damp(this.#look.yaw, yaw, 5, dt);
    this.#look.pitch = damp(this.#look.pitch, pitch, 5, dt);
    add('neck', [-this.#look.pitch * 0.35, this.#look.yaw * 0.4, 0]);
    add('head', [-this.#look.pitch * 0.65, this.#look.yaw * 0.6, 0]);

    // Blend toward the target and write rotations.
    const rate = poseName === 'walk' ? 14 : 7;
    for (const j of JOINT_NAMES) {
      const cur = this.#current.get(j)!;
      const tgt = target.get(j)!;
      cur[0] = damp(cur[0], tgt[0], rate, dt);
      cur[1] = damp(cur[1], tgt[1], rate, dt);
      cur[2] = damp(cur[2], tgt[2], rate, dt);
      const g = joints[j];
      if (!g) continue;
      const rest = restRotation(j);
      g.rotation.set(rest[0] + cur[0], rest[1] + cur[1], rest[2] + cur[2]);
    }

    // Breathing on the chest.
    const chest = joints.chest;
    if (chest) {
      const b = breath(t, seed);
      chest.scale.set(1 + b * 0.5, 1 + b, 1 + b);
    }
  }

  #gazeTarget(t: number, poseName: string, places: Places, look: LookTargets): Vector3 | null {
    if (look.cursor) return look.cursor;
    if (poseName === 'walk' || poseName === 'headDown') return null;
    if ((poseName === 'handRaised' || poseName === 'cheer') && look.camera) return look.camera;
    // Glance at a neighbour for ~2s every 10–16s.
    const period = 10 + (this.seed % 6);
    if (look.neighbour && (t + this.seed * 3.1) % period < 2) return look.neighbour;
    if (this.sit === 1 && (poseName === 'typing' || poseName === 'seated')) {
      return tmpV.set(places.monitor[0], places.monitor[1], places.monitor[2]).clone();
    }
    return null;
  }

  #applySquash(dt: number, joints: Partial<Record<JointName, Group>>): void {
    stepSpring(this.#squash, 0, dt, 170, 9);
    const root = joints.root;
    if (!root) return;
    const s = Math.max(-0.3, Math.min(0.3, this.#squash.x));
    root.scale.set(1 - s * 0.5, 1 + s, 1 - s * 0.5);
  }

  #applyBlink(t: number, body: Group): void {
    if (!this.#blinkGroups) {
      const found: Object3D[] = [];
      body.traverse((o) => {
        if (o.name === 'blink') found.push(o);
      });
      if (found.length === 0) return;
      this.#blinkGroups = found;
    }
    const sleepy = this.out.expression === 'sleepy' ? 0.35 : 0;
    const closed = Math.min(1, blink(t, this.seed) + sleepy * (0.5 + 0.5 * Math.sin(t * 0.8)) * 0.5);
    for (const g of this.#blinkGroups) g.scale.y = 1 - closed * 0.88;
  }

  #applySprings(dt: number, body: Group): void {
    if (!this.#springs) {
      const found: SpringBone[] = [];
      body.traverse((o) => {
        if (!o.name.startsWith(SPRING_PREFIX)) return;
        const kind = o.name.slice(SPRING_PREFIX.length);
        found.push({
          group: o,
          rest: [o.rotation.x, o.rotation.y, o.rotation.z],
          x: spring(0),
          z: spring(0),
          gravity: GRAVITY[kind] ?? 0.5,
          last: null,
          vel: new Vector3(),
        });
      });
      if (found.length === 0) return;
      this.#springs = found;
    }
    if (dt <= 0) return;
    for (const b of this.#springs) {
      const parent = b.group.parent;
      if (!parent) continue;
      b.group.getWorldPosition(tmpV);
      if (!b.last) b.last = tmpV.clone();
      const vel = tmpV2.copy(tmpV).sub(b.last).divideScalar(dt);
      b.last.copy(tmpV);
      // Acceleration in the parent's frame: the dangling end lags behind it.
      const acc = vel.clone().sub(b.vel);
      b.vel.copy(vel);
      parent.getWorldQuaternion(tmpQ).invert();
      acc.applyQuaternion(tmpQ).divideScalar(dt);
      const down = new Vector3(0, -1, 0).applyQuaternion(tmpQ);
      const gx = Math.atan2(-down.z, -down.y) * b.gravity;
      const gz = Math.atan2(down.x, -down.y) * b.gravity;
      const k = 0.012;
      const tx = Math.max(-0.8, Math.min(0.8, gx + acc.z * k));
      const tz = Math.max(-0.8, Math.min(0.8, gz - acc.x * k));
      stepSpring(b.x, tx, dt, 60, 5);
      stepSpring(b.z, tz, dt, 60, 5);
      b.group.rotation.set(b.rest[0] + b.x.x, b.rest[1], b.rest[2] + b.z.x);
    }
  }
}
