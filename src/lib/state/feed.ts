import type { Delta, Snapshot, Worker } from './types';

/** Applies a delta to a worker map in place. */
export function applyDelta(workers: Map<string, Worker>, delta: Delta): void {
  for (const w of delta.added) workers.set(w.id, w);
  for (const w of delta.updated) workers.set(w.id, w);
  for (const id of delta.removed) workers.delete(id);
}

type FeedHandlers = {
  reset(workers: Worker[]): void;
  apply(delta: Delta): void;
  /** A delta went missing; fetch a fresh snapshot. */
  resync(): void;
};

/**
 * Orders the initial snapshot against the delta stream.
 *
 * The listener is attached before the snapshot is requested, so deltas can
 * arrive first: they are held until the snapshot lands, then only those newer
 * than it are applied. A gap in sequence numbers asks for a resync.
 */
export class DeltaFeed {
  #seq: number | null = null;
  #held: Delta[] = [];
  readonly #on: FeedHandlers;

  constructor(handlers: FeedHandlers) {
    this.#on = handlers;
  }

  delta(delta: Delta): void {
    if (this.#seq === null) {
      this.#held.push(delta);
      return;
    }
    if (delta.seq <= this.#seq) return;
    if (delta.seq > this.#seq + 1) {
      this.#seq = null;
      this.#held = [delta];
      this.#on.resync();
      return;
    }
    this.#seq = delta.seq;
    this.#on.apply(delta);
  }

  snapshot(snapshot: Snapshot): void {
    this.#on.reset(snapshot.workers);
    this.#seq = snapshot.seq;
    const held = this.#held.sort((a, b) => a.seq - b.seq);
    this.#held = [];
    for (const delta of held) this.delta(delta);
  }
}
