import { invoke, isTauri } from '@tauri-apps/api/core';
import { SvelteMap } from 'svelte/reactivity';
import { dnaFor, kindClass, type CharacterDna } from '../character/dna';

const STORAGE_KEY = 'lexmata-office:dna';

/** Key under which a worker's look is saved: the same seed and kind always look the same. */
export const appearanceKey = (seed: string, kind: string): string => `${kindClass(kind)}|${seed}`;

/** Sanity check for saved data: a stale or hand-edited entry falls back to the generated look. */
function looksLikeDna(value: unknown): value is CharacterDna {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<CharacterDna>;
  return typeof v.skin === 'string' && !!v.hair && !!v.eyes && !!v.outfit && Array.isArray(v.accessories);
}

/** Customised appearances, layered over the generated DNA and persisted. */
class Appearance {
  readonly overrides = new SvelteMap<string, CharacterDna>();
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
      for (const [key, dna] of Object.entries(saved)) if (looksLikeDna(dna)) this.overrides.set(key, dna);
    })();
    return this.#loaded;
  }

  dna(seed: string, kind: string): CharacterDna {
    return this.overrides.get(appearanceKey(seed, kind)) ?? dnaFor(seed, kind);
  }

  isCustom(seed: string, kind: string): boolean {
    return this.overrides.has(appearanceKey(seed, kind));
  }

  async save(seed: string, kind: string, dna: CharacterDna | null): Promise<void> {
    const key = appearanceKey(seed, kind);
    if (dna) this.overrides.set(key, dna);
    else this.overrides.delete(key);
    if (isTauri()) {
      await invoke('save_dna', { key, dna });
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(this.overrides)));
    }
  }
}

export const appearance = new Appearance();
