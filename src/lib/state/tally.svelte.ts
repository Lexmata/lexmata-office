import { emptyTally, localDate, updateTally, type TallyState } from './tally';
import type { Worker } from './types';

const KEY = 'lexmata-office:tally';

function load(): TallyState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as TallyState;
  } catch {
    // Corrupt or unavailable storage: start fresh.
  }
  return emptyTally(localDate(new Date()));
}

/** Today's completed tasks, kept across restarts of the app. */
class Tally {
  total = $state(0);
  #state: TallyState = load();

  observe(workers: Iterable<Worker>): void {
    const { state, total } = updateTally(this.#state, workers, new Date());
    this.#state = state;
    if (total !== this.total) this.total = total;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Storage full or blocked; the count still works for this session.
    }
  }
}

export const tally = new Tally();
