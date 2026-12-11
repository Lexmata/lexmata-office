import { invoke, isTauri } from '@tauri-apps/api/core';
import { SvelteMap } from 'svelte/reactivity';
import { kindClass } from '../sprites/kinds';

const STORAGE_KEY = 'lexmata-office:dna';
/** Saved entries are `sprite|<kind>|<seed>` → `{ sprite: <cast id> }`. */
const SPRITE_PREFIX = 'sprite|';

/** Key under which a worker's look is saved: the same seed and kind always look the same. */
export const appearanceKey = (seed: string, kind: string): string => `${kindClass(kind)}|${seed}`;

/** Which chibi each worker was recast as, persisted. Entries from the old 3D customiser are ignored. */
class Appearance {
  readonly sprites = new SvelteMap<string, string>();
  #loaded: Promise<void> | undefined;

  load(): Promise<void> {
    this.#loaded ??= (async () => {
      let saved: Record<string, unknown> = {};
      try {
        saved = isTauri()
          ? await invoke<Record<string, unknown>>('load_dna')
          : (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>);
      } catch (err) {
        console.warn('[office] could not load appearances', err);
      }
      for (const [key, value] of Object.entries(saved)) {
        if (!key.startsWith(SPRITE_PREFIX)) continue;
        const sprite = (value as { sprite?: unknown } | null)?.sprite;
        if (typeof sprite === 'string') this.sprites.set(key.slice(SPRITE_PREFIX.length), sprite);
      }
    })();
    return this.#loaded;
  }

  /** The cast member chosen for a worker, if any. */
  sprite(seed: string, kind: string): string | undefined {
    return this.sprites.get(appearanceKey(seed, kind));
  }

  async saveSprite(seed: string, kind: string, id: string | null): Promise<void> {
    const key = appearanceKey(seed, kind);
    if (id) this.sprites.set(key, id);
    else this.sprites.delete(key);
    if (isTauri()) {
      await invoke('save_dna', { key: SPRITE_PREFIX + key, dna: id ? { sprite: id } : null });
    } else {
      const all: Record<string, unknown> = {};
      for (const [k, sprite] of this.sprites) all[SPRITE_PREFIX + k] = { sprite };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    }
  }
}

export const appearance = new Appearance();
