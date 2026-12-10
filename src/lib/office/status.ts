import type { ExpressionName } from '../character/expressions';
import type { WorkerStatus } from '../state/types';

/** Face for each status, per the spec's animation table. */
export const STATUS_EXPRESSION: Record<WorkerStatus, ExpressionName> = {
  working: 'focused',
  idle: 'content',
  done: 'proud',
  needsInput: 'startled',
  error: 'worried',
  gone: 'content',
};

/** Monitor colour and glow strength for each status, plus `off` for an empty desk. */
export const SCREEN: Record<WorkerStatus | 'off', { color: string; glow: number }> = {
  working: { color: '#c9f5e6', glow: 0.22 },
  idle: { color: '#7d9c95', glow: 0 },
  done: { color: '#d9f2b4', glow: 0.15 },
  needsInput: { color: '#ffd9a6', glow: 0.25 },
  error: { color: '#f2b0b0', glow: 0.2 },
  gone: { color: '#2e323a', glow: 0 },
  off: { color: '#2e323a', glow: 0 },
};

/** Status colour, for tooltips and the panel. */
export const STATUS_COLOR: Record<WorkerStatus, string> = {
  working: '#7fc8a9',
  idle: '#c9c2b8',
  done: '#f2c94c',
  needsInput: '#f2994a',
  error: '#e06666',
  gone: '#c9c2b8',
};
