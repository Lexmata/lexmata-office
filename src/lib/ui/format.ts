import type { WorkerStatus } from '../state/types';

export const STATUS_LABEL: Record<WorkerStatus, string> = {
  working: 'Working',
  idle: 'Idle',
  done: 'Done',
  needsInput: 'Needs input',
  error: 'Error',
  gone: 'Gone',
};

/** "just now", "42s", "5m", "3h 12m", "2d 4h". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** Where a worker runs, for people: `Windows`, `Ubuntu (WSL) on studio`. */
export function whereLabel(worker: { host: string; office?: string }): string {
  if (!worker.office) return hostLabel(worker.host);
  // A peer's own machine is just "studio"; its other hosts say where on it.
  return worker.host === 'local' ? worker.office : `${hostLabel(worker.host)} on ${worker.office}`;
}

/** Host label for people: `Windows`, `Ubuntu (WSL)`. */
export function hostLabel(host: string): string {
  if (host === 'windows') return 'Windows';
  if (host === 'local') return 'This machine';
  if (host.startsWith('wsl:')) return `${host.slice(4)} (WSL)`;
  return host;
}
