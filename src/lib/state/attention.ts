import type { Worker, WorkerStatus } from './types';

/**
 * Tracks which workers need input, so the app can chime and notify once per
 * transition into `needsInput` rather than on every update.
 */
export class AttentionTracker {
  #last = new Map<string, WorkerStatus>();
  #primed = false;

  /**
   * Feeds the current workers. Returns the workers that just started needing
   * input, and how many need it now. The first call only primes the tracker:
   * workers already waiting at launch don't all ring at once.
   */
  update(workers: Iterable<Worker>): { fresh: Worker[]; count: number } {
    const fresh: Worker[] = [];
    const next = new Map<string, WorkerStatus>();
    let count = 0;
    for (const w of workers) {
      next.set(w.id, w.status);
      if (w.status !== 'needsInput') continue;
      count++;
      if (this.#primed && this.#last.get(w.id) !== 'needsInput') fresh.push(w);
    }
    this.#last = next;
    this.#primed = true;
    return { fresh, count };
  }
}

/** Notification text for a worker that needs input. */
export function notificationFor(worker: Worker): { title: string; body: string } {
  const place = worker.repo?.name ?? worker.cwd?.split(/[\\/]/).filter(Boolean).pop() ?? worker.host;
  const where = worker.office ? `${place} on ${worker.office}` : place;
  const who = worker.kind.charAt(0).toUpperCase() + worker.kind.slice(1);
  return {
    title: `${who} needs your input`,
    body: worker.title ? `${where}: ${worker.title}` : where,
  };
}
