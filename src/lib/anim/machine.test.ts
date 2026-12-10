import { describe, expect, it } from 'vitest';
import {
  CHEER_SECS,
  COOLER_AFTER_SECS,
  COOLER_STAY_SECS,
  SLEEPY_AFTER_SECS,
  initial,
  output,
  step,
  type MachineState,
} from './machine';
import type { WorkerStatus } from '../state/types';

/** Steps the machine once per second from `from` to `to`, at a fixed status. */
function run(state: MachineState, status: WorkerStatus, from: number, to: number): MachineState {
  let s = state;
  for (let t = from; t <= to; t += 1) s = step(s, { now: t, status });
  return s;
}

describe('animation state machine', () => {
  it('walks a new worker from the door to the seat', () => {
    let s = initial('working', 0, 1, false);
    expect(s.mode).toBe('enter');
    expect(output(s, 0)).toMatchObject({ goal: 'seat', pose: 'walk' });

    s = step(s, { now: 2, status: 'working', arrived: true });
    expect(s.mode).toBe('seat');
    expect(output(s, 2)).toMatchObject({ goal: 'seat', pose: 'typing', expression: 'focused' });
    expect(output(s, 2).effects).toContain('typing');
  });

  it('starts workers seen at load time already seated', () => {
    const s = initial('idle', 0, 1, true);
    expect(s.mode).toBe('seat');
    expect(output(s, 0).pose).not.toBe('walk');
  });

  it('maps every status to its seated pose and expression', () => {
    const cases: [WorkerStatus, string, string][] = [
      ['working', 'typing', 'focused'],
      ['needsInput', 'handRaised', 'startled'],
      ['error', 'headDown', 'worried'],
    ];
    for (const [status, pose, expression] of cases) {
      const s = initial(status, 0, 3, true);
      expect(output(s, 0)).toMatchObject({ pose, expression });
    }
  });

  it('shows alert and rain effects for needsInput and error', () => {
    expect(output(initial('needsInput', 0, 1, true), 0).effects).toContain('alert');
    expect(output(initial('error', 0, 1, true), 0).effects).toContain('rain');
  });

  it('cheers on finishing, then sits back down', () => {
    let s = initial('working', 0, 1, true);
    s = step(s, { now: 10, status: 'done' });
    expect(s.mode).toBe('cheer');
    expect(output(s, 10)).toMatchObject({ pose: 'cheer', expression: 'proud' });
    expect(output(s, 10).effects).toEqual(expect.arrayContaining(['check', 'confetti']));

    s = run(s, 'done', 11, 10 + CHEER_SECS);
    expect(s.mode).toBe('seat');
    expect(output(s, 10 + CHEER_SECS).effects).not.toContain('confetti');
  });

  it('visits the water cooler once per finish', () => {
    let s = step(initial('working', 0, 1, true), { now: 0, status: 'done' });
    s = run(s, 'done', 1, COOLER_AFTER_SECS);
    expect(s.mode).toBe('cooler');
    expect(output(s, COOLER_AFTER_SECS)).toMatchObject({ goal: 'cooler', pose: 'walk' });

    const at = COOLER_AFTER_SECS + 5;
    s = step(s, { now: at, status: 'done', arrived: true });
    expect(output(s, at).pose).toBe('standing');
    s = run(s, 'done', at + 1, at + COOLER_STAY_SECS);
    expect(s.mode).toBe('back');

    s = step(s, { now: at + 20, status: 'done', arrived: true });
    expect(s.mode).toBe('seat');
    s = run(s, 'done', at + 21, at + 200);
    expect(s.mode).toBe('seat');
  });

  it('heads back to the desk when work arrives during a cooler break', () => {
    let s = step(initial('working', 0, 1, true), { now: 0, status: 'done' });
    s = run(s, 'done', 1, COOLER_AFTER_SECS);
    s = step(s, { now: COOLER_AFTER_SECS + 1, status: 'working' });
    expect(s.mode).toBe('back');
    expect(output(s, COOLER_AFTER_SECS + 1).goal).toBe('seat');
  });

  it('stops cheering when a new status arrives', () => {
    let s = step(initial('working', 0, 1, true), { now: 0, status: 'done' });
    s = step(s, { now: 1, status: 'needsInput' });
    expect(s.mode).toBe('seat');
    expect(output(s, 1).pose).toBe('handRaised');
  });

  it('walks a removed worker out of the door, then reports gone', () => {
    let s = initial('working', 0, 1, true);
    s = step(s, { now: 5, status: 'working', removed: true });
    expect(s.mode).toBe('leave');
    expect(output(s, 5)).toMatchObject({ goal: 'door', pose: 'walk' });
    s = step(s, { now: 9, status: 'working', removed: true, arrived: true });
    expect(s.mode).toBe('gone');
  });

  it('turns sleepy after a long idle', () => {
    const s = initial('idle', 0, 1, true);
    expect(output(s, 1).expression).toBe('content');
    expect(output(s, SLEEPY_AFTER_SECS + 1).expression).toBe('sleepy');
    expect(output(s, SLEEPY_AFTER_SECS + 1).effects).toContain('zzz');
  });

  it('fidgets with a stretch now and then while idle', () => {
    const s = initial('idle', 0, 0, true);
    const poses = new Set<string>();
    for (let t = 0; t < 60; t += 0.5) poses.add(output(s, t).pose);
    expect(poses).toEqual(new Set(['stretch', 'leanBack']));
  });

  it('returns the same state when nothing changes', () => {
    const s = initial('working', 0, 1, true);
    expect(step(s, { now: 1, status: 'working' })).toBe(s);
  });
});
