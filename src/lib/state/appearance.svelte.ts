import { invoke, isTauri } from '@tauri-apps/api/core';
import { SvelteMap } from 'svelte/reactivity';
import { dnaFor, kindClass, type CharacterDna } from '../character/dna';

const STORAGE_KEY = 'lexmata-office:dna';
const SPRITE_PREFIX = 'sprite|';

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
  /** Chosen cast member per worker, for the sprite style. Saved under `sprite|<key>`. */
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
        if (key.startsWith(SPRITE_PREFIX)) {
          const sprite = (value as { sprite?: unknown } | null)?.sprite;
          if (typeof sprite === 'string') this.sprites.set(key.slice(SPRITE_PREFIX.length), sprite);
        } else if (looksLikeDna(value)) {
          this.overrides.set(key, value);
        }
      }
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
    if (isTauri()) await invoke('save_dna', { key, dna });
    else this.#saveLocal();
  }

  /** The cast member chosen for a worker, if any. */
  sprite(seed: string, kind: string): string | undefined {
    return this.sprites.get(appearanceKey(seed, kind));
  }

  async saveSprite(seed: string, kind: string, id: string | null): Promise<void> {
    const key = appearanceKey(seed, kind);
    if (id) this.sprites.set(key, id);
    else this.sprites.delete(key);
    if (isTauri()) await invoke('save_dna', { key: SPRITE_PREFIX + key, dna: id ? { sprite: id } : null });
    else this.#saveLocal();
  }

  #saveLocal(): void {
    const all: Record<string, unknown> = Object.fromEntries(this.overrides);
    for (const [key, sprite] of this.sprites) all[SPRITE_PREFIX + key] = { sprite };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  }
}

export const appearance = new Appearance();
