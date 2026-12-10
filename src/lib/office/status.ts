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

/** Marker colour above each worker, until M4's bubbles and effects. */
export const STATUS_COLOR: Record<WorkerStatus, string> = {
  working: '#7fc8a9',
  idle: '#c9c2b8',
  done: '#f2c94c',
  needsInput: '#f2994a',
  error: '#e06666',
  gone: '#c9c2b8',
};
