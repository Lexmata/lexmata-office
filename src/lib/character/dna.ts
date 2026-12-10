import { Rng } from './prng';

export type KindClass = 'claude' | 'kiro' | 'opencode' | 'other';

export const HAIR_STYLES = ['bob', 'spiky', 'bun', 'ponytail', 'curly', 'buzz', 'long'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const EYE_SHAPES = ['round', 'almond', 'sleepy'] as const;
export type EyeShape = (typeof EYE_SHAPES)[number];

export const SHIRT_STYLES = ['tee', 'collared'] as const;
export type ShirtStyle = (typeof SHIRT_STYLES)[number];

export const OUTER_STYLES = ['cardigan', 'hoodie', 'vest', 'none'] as const;
export type OuterStyle = (typeof OUTER_STYLES)[number];

export const LEG_STYLES = ['trousers', 'skirt'] as const;
export type LegStyle = (typeof LEG_STYLES)[number];

export const ACCESSORIES = ['glasses', 'headphones', 'beanie', 'catEarHood', 'bandana', 'earring'] as const;
export type Accessory = (typeof ACCESSORIES)[number];

/** Accessories that sit on top of the head; a worker wears at most one. */
export const HEADWEAR: readonly Accessory[] = ['beanie', 'catEarHood', 'bandana'];

/** Curated palettes. Every generated colour comes from one of these. */
export const PALETTES = {
  skin: ['#ffe3cc', '#f9d3b4', '#efbd96', '#dba67e', '#bf845c', '#94603f', '#6e4631'],
  hair: [
    '#2e2430', '#4a3328', '#7a4b2a', '#c58a4b', '#e8c77d',
    '#d96c4e', '#9e6ab8', '#5f8fd1', '#f0a6c0', '#e9e4dc',
  ],
  iris: ['#5b3a29', '#3e6b8a', '#4f7d4f', '#7a5fa8', '#2f2f3a', '#b07a3a'],
  shirt: ['#ffffff', '#f6e7a8', '#bfe3c4', '#c9dcf5', '#f7c6d0', '#e4d4f5', '#f5d2b4', '#dcdcdc'],
  outerNeutral: ['#8c9aa8', '#b8a48c', '#6f7f6a', '#a8a8b8', '#5d6b7a', '#c7b8a3'],
  legs: ['#3f4a63', '#5b4b3f', '#2f3440', '#7a8a9e', '#9c7b5b', '#4f6b5a'],
  shoes: ['#f4f4f4', '#3a3a3a', '#c0574a', '#5a7fb0', '#e8c26a'],
  accent: ['#4fb3a5', '#e0b84f', '#d96b8a', '#6b9be0', '#7cc46b'],
} as const;

/** Signature outer-layer colours worn by Claude, Kiro and OpenCode workers. */
export const KIND_COLORS = { claude: '#e8834a', kiro: '#8a5cd6', opencode: '#3d4452' } as const;

/** Lanyard and trim colour per signature kind; OpenCode's charcoal gets a mint accent. */
export const KIND_ACCENTS = { claude: '#e8834a', kiro: '#8a5cd6', opencode: '#5fd3a8' } as const;

export type CharacterDna = {
  kind: KindClass;
  /** Overall scale, around 1. */
  height: number;
  skin: string;
  freckles: boolean;
  hair: { style: HairStyle; color: string };
  eyes: { shape: EyeShape; iris: string };
  outfit: {
    shirt: { style: ShirtStyle; color: string };
    outer: { style: OuterStyle; color: string };
    legs: { style: LegStyle; color: string };
    shoes: string;
  };
  /** Zero to two, never two pieces of headwear, never headphones under a hood. */
  accessories: Accessory[];
  /** Lanyard strap, bandana and similar trim. */
  accent: string;
  /** Kiro's ghost keychain. */
  keychain: boolean;
};

/** Collapse a free-form agent kind into the looks we render. */
export function kindClass(kind: string): KindClass {
  const k = kind.trim().toLowerCase();
  return k === 'claude' || k === 'kiro' || k === 'opencode' ? k : 'other';
}

/** Whether `next` can be worn alongside `chosen`. */
export function compatible(chosen: readonly Accessory[], next: Accessory): boolean {
  if (chosen.includes(next)) return false;
  if (HEADWEAR.includes(next) && chosen.some((a) => HEADWEAR.includes(a))) return false;
  const pair = new Set([...chosen, next]);
  return !(pair.has('headphones') && pair.has('catEarHood'));
}

/**
 * Deterministic appearance for a worker. The same seed (normally the repo path)
 * and kind always produce the same person.
 */
export function dnaFor(seed: string, kind: string): CharacterDna {
  const cls = kindClass(kind);
  const rng = new Rng(`${seed}\u0000${cls}`);

  const skin = rng.pick(PALETTES.skin);
  const freckles = rng.chance(0.25);
  const hair = { style: rng.pick(HAIR_STYLES), color: rng.pick(PALETTES.hair) };
  const eyes = { shape: rng.pick(EYE_SHAPES), iris: rng.pick(PALETTES.iris) };
  const shirt = { style: rng.pick(SHIRT_STYLES), color: rng.pick(PALETTES.shirt) };

  // Signature kinds always wear their outer layer.
  const outerStyle =
    cls === 'other' ? rng.pick(OUTER_STYLES) : rng.pick(OUTER_STYLES.filter((s) => s !== 'none'));
  const outerColor = cls === 'other' ? rng.pick(PALETTES.outerNeutral) : KIND_COLORS[cls];

  const legs = { style: rng.pick(LEG_STYLES), color: rng.pick(PALETTES.legs) };
  const shoes = rng.pick(PALETTES.shoes);

  const accessories: Accessory[] = [];
  const count = rng.pick([0, 1, 1, 2]);
  for (let attempts = 0; accessories.length < count && attempts < 8; attempts++) {
    const next = rng.pick(ACCESSORIES);
    if (compatible(accessories, next)) accessories.push(next);
  }

  const accent = cls === 'other' ? rng.pick(PALETTES.accent) : KIND_ACCENTS[cls];

  return {
    kind: cls,
    height: rng.range(0.96, 1.04),
    skin,
    freckles,
    hair,
    eyes,
    outfit: { shirt, outer: { style: outerStyle, color: outerColor }, legs, shoes },
    accessories,
    accent,
    keychain: cls === 'kiro',
  };
}
