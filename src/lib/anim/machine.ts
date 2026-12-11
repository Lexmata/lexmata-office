import type { ExpressionName } from './expressions';
import type { WorkerStatus } from '../state/types';
import type { PoseName } from './poses';

/**
 * Per-worker behaviour, as a pure state machine. The scene feeds it the
 * worker's status, the clock, and "arrived" events from the walker; it answers
 * where the worker should be, how they hold themselves, and their face.
 *
 * Modes:
 * - `enter`: walking from the door to the seat (new worker).
 * - `seat`: at the desk; the pose follows the status.
 * - `cheer`: just finished; standing at the desk with a check bubble.
 * - `cooler`: walking to the water cooler, lingering there, then `back`.
 * - `break`: idle for a while, so off to the break room (ping-pong, coffee or
 *   the fridge), staying a while once there, then `back`.
 * - `back`: walking from the cooler or the break room to the seat.
 * - `leave`: the worker is gone; walking out of the door.
 * - `gone`: out of the door; the scene can drop the actor.
 */
export type Mode = 'enter' | 'seat' | 'cheer' | 'cooler' | 'break' | 'back' | 'leave' | 'gone';

export type Goal = 'seat' | 'cooler' | 'break' | 'door';

export type MachineState = {
  mode: Mode;
  /** Clock (seconds) when `mode` was entered. */
  since: number;
  /** Status the worker had when last stepped. */
  status: WorkerStatus;
  /** Clock when `status` last changed, as seen by the machine. */
  statusSince: number;
  /** Whether the walker has reached the current goal. */
  arrived: boolean;
  /** One cooler trip per `done` episode. */
  visitedCooler: boolean;
  /** Seed for the idle fidget timeline. */
  seed: number;
  /** Clock after which an idle worker may next take a break. */
  breakAt: number;
  /** Seconds to stay in the break room on the current break. */
  breakStay: number;
  /** Breaks taken so far, to vary where each one goes. */
  breaks: number;
};

export type Output = {
  goal: Goal;
  /** `walk` while not yet at the goal; otherwise the pose to hold. */
  pose: PoseName;
  expression: ExpressionName;
  /** Effects anchored to this worker. */
  effects: Effect[];
};

export type Effect = 'check' | 'alert' | 'rain' | 'confetti' | 'typing' | 'steam' | 'zzz';

/** Seconds standing at the desk after finishing, before considering a cooler trip. */
export const CHEER_SECS = 3;
/** Seconds after `done` before walking to the water cooler. */
export const COOLER_AFTER_SECS = 30;
/** Seconds spent at the cooler. */
export const COOLER_STAY_SECS = 8;
/** Idle seconds before the first trip to the break room. */
export const BREAK_AFTER_SECS = 40;
/** Seconds back at the desk before another break. */
export const BREAK_EVERY_SECS = 120;
/** Shortest stay in the break room; each break adds up to 20s more. */
export const BREAK_STAY_SECS = 25;
/** Idle seconds before the face goes sleepy. */
export const SLEEPY_AFTER_SECS = 600;
/** Seconds of confetti after finishing. */
export const CONFETTI_SECS = 1.6;

export function initial(status: WorkerStatus, now: number, seed: number, seated: boolean): MachineState {
  return {
    mode: seated ? 'seat' : 'enter',
    since: now,
    status,
    statusSince: now,
    arrived: seated,
    visitedCooler: false,
    seed,
    breakAt: now + BREAK_AFTER_SECS + (seed % 15),
    breakStay: BREAK_STAY_SECS,
    breaks: 0,
  };
}

/** Whether an idle worker at their desk is due a break (if the break room has space). */
export function breakDue(state: MachineState, now: number): boolean {
  return state.mode === 'seat' && state.arrived && state.status === 'idle' && now >= state.breakAt;
}

function enter(state: MachineState, mode: Mode, now: number, arrived = false): MachineState {
  return { ...state, mode, since: now, arrived };
}

export type Input = {
  now: number;
  status: WorkerStatus;
  /** The worker no longer exists in the store. */
  removed?: boolean;
  /** The walker reached the goal of the current output this frame. */
  arrived?: boolean;
  /** A spot in the break room is held for this worker, so a due break can start. */
  canBreak?: boolean;
};

/** Advances the machine by one tick. Pure: returns a new state, or the same one if nothing changed. */
export function step(state: MachineState, input: Input): MachineState {
  const { now } = input;
  let s = state;

  if (input.status !== s.status) {
    const done = input.status === 'done';
    s = { ...s, status: input.status, statusSince: now, visitedCooler: done ? false : s.visitedCooler };
    // Just gone idle: the first break comes after a while at the desk.
    if (input.status === 'idle') s = { ...s, breakAt: now + BREAK_AFTER_SECS + (s.seed % 15) };
    // A fresh finish while at the desk: celebrate.
    if (done && s.mode === 'seat') s = enter(s, 'cheer', now, true);
    // Anything new while celebrating or away from the desk: back to work.
    if (!done && s.mode === 'cheer') s = enter(s, 'seat', now, true);
    else if (!done && s.mode === 'cooler') s = enter(s, 'back', now);
    // Work (or anything but idling) calls them back from a break.
    if (input.status !== 'idle' && s.mode === 'break') s = enter(s, 'back', now);
  }

  if (input.removed || s.status === 'gone') {
    if (s.mode === 'gone') return s;
    if (s.mode !== 'leave') return enter(s, 'leave', now);
  }

  // Cooler and break stays are timed from arrival, so restart the clock there.
  if (input.arrived && !s.arrived) {
    s = { ...s, arrived: true, since: s.mode === 'cooler' || s.mode === 'break' ? now : s.since };
  }

  const elapsed = now - s.since;
  switch (s.mode) {
    case 'enter':
    case 'back':
      if (s.arrived) return enter(s, s.status === 'done' && s.mode === 'enter' ? 'cheer' : 'seat', now, true);
      return s;
    case 'cheer':
      if (elapsed >= CHEER_SECS) return enter(s, 'seat', now, true);
      return s;
    case 'seat':
      if (s.status === 'done' && !s.visitedCooler && now - s.statusSince >= COOLER_AFTER_SECS) {
        return { ...enter(s, 'cooler', now), visitedCooler: true };
      }
      if (input.canBreak && breakDue(s, now)) {
        const stay = BREAK_STAY_SECS + (fnvMix(s.seed, s.breaks) % 21);
        return { ...enter(s, 'break', now), breakStay: stay, breaks: s.breaks + 1 };
      }
      return s;
    case 'cooler':
      if (s.arrived && elapsed >= COOLER_STAY_SECS) return enter(s, 'back', now);
      return s;
    case 'break':
      if (s.arrived && elapsed >= s.breakStay) {
        return { ...enter(s, 'back', now), breakAt: now + BREAK_EVERY_SECS + (fnvMix(s.seed, s.breaks) % 60) };
      }
      return s;
    case 'leave':
      if (s.arrived) return enter(s, 'gone', now, true);
      return s;
    case 'gone':
      return s;
  }
}

/** A small, stable spread of numbers from a seed and a counter. */
function fnvMix(seed: number, n: number): number {
  return Math.abs(Math.imul(seed + 1, 2654435761) ^ Math.imul(n + 1, 40503)) >>> 0;
}

/** Pose for a worker sitting at the desk, by status, with idle fidgets on a seeded timeline. */
function seatedPose(state: MachineState, now: number): PoseName {
  switch (state.status) {
    case 'working':
      return 'typing';
    case 'needsInput':
      return 'handRaised';
    case 'error':
      return 'headDown';
    case 'done':
      return 'leanBack';
    case 'idle':
    case 'gone': {
      // Every ~20s, a short stretch; otherwise lean back.
      const period = 20 + (state.seed % 7);
      const t = (now - state.statusSince + state.seed) % period;
      return t < 2.5 ? 'stretch' : 'leanBack';
    }
  }
}

function expressionFor(state: MachineState, now: number, walking: boolean): ExpressionName {
  if (state.mode === 'cheer') return 'proud';
  if (walking) return state.mode === 'leave' ? 'content' : state.status === 'done' ? 'proud' : 'content';
  switch (state.status) {
    case 'working':
      return 'focused';
    case 'idle':
      return now - state.statusSince >= SLEEPY_AFTER_SECS ? 'sleepy' : 'content';
    case 'done':
      return 'proud';
    case 'needsInput':
      // Alternate between surprise and worry, so it reads as "waiting on you".
      return Math.floor((now - state.statusSince) / 2.5) % 2 === 0 ? 'startled' : 'worried';
    case 'error':
      return 'worried';
    case 'gone':
      return 'content';
  }
}

export function goalOf(mode: Mode): Goal {
  switch (mode) {
    case 'cooler':
      return 'cooler';
    case 'break':
      return 'break';
    case 'leave':
    case 'gone':
      return 'door';
    default:
      return 'seat';
  }
}

export function output(state: MachineState, now: number): Output {
  const goal = goalOf(state.mode);
  const walking = !state.arrived;
  const effects: Effect[] = [];

  let pose: PoseName;
  if (walking) pose = 'walk';
  else if (state.mode === 'cheer') pose = 'cheer';
  else if (state.mode === 'cooler' || state.mode === 'break' || state.mode === 'gone') pose = 'standing';
  else pose = seatedPose(state, now);

  const atDesk = state.mode === 'seat' || state.mode === 'cheer';
  if (atDesk) {
    if (state.status === 'working') effects.push('typing', 'steam');
    if (state.status === 'needsInput') effects.push('alert');
    if (state.status === 'error') effects.push('rain');
    if (state.status === 'idle' && now - state.statusSince >= SLEEPY_AFTER_SECS) effects.push('zzz');
  }
  if (state.status === 'done' && state.mode !== 'leave' && state.mode !== 'gone') effects.push('check');
  if (state.mode === 'cheer' && now - state.since < CONFETTI_SECS) effects.push('confetti');

  return { goal, pose, expression: expressionFor(state, now, walking), effects };
}
