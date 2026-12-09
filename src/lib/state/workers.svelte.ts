import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { SvelteMap } from 'svelte/reactivity';
import { demoWorkers } from './demo';
import { DeltaFeed, applyDelta } from './feed';
import type { Delta, Snapshot, Worker } from './types';

export const DELTA_EVENT = 'office://delta';

/** Live worker list: the backend's snapshot plus `office://delta` events. */
export class WorkerStore {
  readonly workers = new SvelteMap<string, Worker>();
  /** `tauri` for live data, `demo` for the browser stand-in. */
  mode = $state<'connecting' | 'tauri' | 'demo'>('connecting');

  #reset(list: Worker[]): void {
    this.workers.clear();
    for (const w of list) this.workers.set(w.id, w);
  }

  /** Starts feeding the store. Returns a function that stops it. */
  async connect(): Promise<() => void> {
    if (!isTauri()) {
      this.mode = 'demo';
      const tick = () => this.#reset(demoWorkers(Date.now()));
      tick();
      const timer = setInterval(tick, 1000);
      return () => clearInterval(timer);
    }

    const fetchSnapshot = () =>
      invoke<Snapshot>('snapshot')
        .then((snapshot) => feed.snapshot(snapshot))
        .catch((err: unknown) => console.error('[office] snapshot failed', err));

    const feed = new DeltaFeed({
      reset: (list) => this.#reset(list),
      apply: (delta) => applyDelta(this.workers, delta),
      resync: () => void fetchSnapshot(),
    });

    // Listen first, so no delta slips between the snapshot and the listener.
    const unlisten = await listen<Delta>(DELTA_EVENT, (event) => feed.delta(event.payload));
    await fetchSnapshot();
    this.mode = 'tauri';
    return unlisten;
  }
}

export const workerStore = new WorkerStore();
