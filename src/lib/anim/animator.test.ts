import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { JOINT_NAMES, type JointName } from '../character/rig';
import type { WorkerStatus } from '../state/types';
import { Animator, type Places } from './animator';
import { NavGrid } from './nav';
import { SEAT_HEIGHT } from './poses';

const places: Places = {
  stand: [1, 1.2],
  seat: [1, 0.8],
  seatYaw: Math.PI,
  monitor: [1, 1.2, -0.2],
  cooler: [-3, 2],
  coolerYaw: -Math.PI / 2,
  doorIn: [-4, -2],
  doorOut: [-5, -2],
};
const nav = new NavGrid(9, []);

function rig(): { body: Group; joints: Partial<Record<JointName, Group>> } {
  const body = new Group();
  const joints: Partial<Record<JointName, Group>> = {};
  for (const j of JOINT_NAMES) {
    joints[j] = new Group();
    body.add(joints[j]!);
  }
  return { body, joints };
}

/** Runs the animator at 30fps for `secs`, returning the final clock. */
function simulate(a: Animator, from: number, secs: number, status: WorkerStatus, removed = false) {
  const { body, joints } = rig();
  const dt = 1 / 30;
  let now = from;
  for (let i = 0; i < secs * 30; i++) {
    now += dt;
    a.update(dt, now, status, removed, places, nav, body, joints, {});
  }
  return { now, body };
}

describe('Animator', () => {
  it('walks a newcomer in from the door and seats them', () => {
    const a = new Animator('working', 3, places, false, 0);
    expect(a.pos).toEqual(places.doorOut);
    const { now, body } = simulate(a, 0, 15, 'working');
    expect(a.sit).toBe(1);
    expect(a.machine.mode).toBe('seat');
    expect(body.position.x).toBeCloseTo(places.seat[0], 3);
    expect(body.position.z).toBeCloseTo(places.seat[1], 3);
    expect(body.position.y).toBeCloseTo(SEAT_HEIGHT, 3);
    expect(a.out.pose).toBe('typing');
    expect(now).toBeGreaterThan(14);
  });

  it('stands to cheer when done, then sits back down', () => {
    const a = new Animator('working', 3, places, true, 0);
    let { now } = simulate(a, 0, 1, 'done');
    expect(a.machine.mode).toBe('cheer');
    expect(a.sit).toBe(0);
    ({ now } = simulate(a, now, 5, 'done'));
    expect(a.machine.mode).toBe('seat');
    expect(a.sit).toBe(1);
  });

  it('walks a removed worker out of the door', () => {
    const a = new Animator('idle', 3, places, true, 0);
    simulate(a, 0, 20, 'idle', true);
    expect(a.gone).toBe(true);
    expect(a.pos).toEqual(places.doorOut);
  });

  it('gets up and moves when the desk moves', () => {
    const a = new Animator('working', 3, places, true, 0);
    const moved: Places = { ...places, stand: [2, 3.2], seat: [2, 2.8] };
    const { body, joints } = rig();
    let now = 0;
    for (let i = 0; i < 300; i++) {
      now += 1 / 30;
      a.update(1 / 30, now, 'working', false, moved, nav, body, joints, {});
    }
    expect(a.sit).toBe(1);
    expect(body.position.x).toBeCloseTo(2, 3);
    expect(body.position.z).toBeCloseTo(2.8, 3);
  });
});
