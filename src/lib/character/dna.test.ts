import { describe, expect, it } from 'vitest';
import {
  ACCESSORIES,
  EYE_SHAPES,
  HAIR_STYLES,
  HEADWEAR,
  KIND_ACCENTS,
  KIND_COLORS,
  PALETTES,
  dnaFor,
  kindClass,
} from './dna';
import { Rng, fnv1a, mulberry32 } from './prng';

const seeds = Array.from({ length: 300 }, (_, i) => `/home/dev/repo-${i}`);
const kinds = ['claude', 'kiro', 'codex'];

describe('prng', () => {
  it('matches the FNV-1a reference vectors', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    expect(fnv1a('foobar')).toBe(0xbf9cf968);
  });

  it('is deterministic and stays in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('refuses to pick from an empty list', () => {
    expect(() => new Rng('x').pick([])).toThrow(RangeError);
  });
});

describe('dnaFor', () => {
  it('returns the same person for the same seed and kind', () => {
    expect(dnaFor('/repo/a', 'claude')).toEqual(dnaFor('/repo/a', 'claude'));
  });

  it('gives a different person to a different kind in the same repo', () => {
    expect(dnaFor('/repo/a', 'claude')).not.toEqual(dnaFor('/repo/a', 'kiro'));
  });

  it('covers every hair style and eye shape across many seeds', () => {
    const all = seeds.map((s) => dnaFor(s, 'other'));
    expect(new Set(all.map((d) => d.hair.style))).toEqual(new Set(HAIR_STYLES));
    expect(new Set(all.map((d) => d.eyes.shape))).toEqual(new Set(EYE_SHAPES));
  });

  it('only uses palette colours and valid ranges', () => {
    for (const kind of kinds) {
      for (const seed of seeds) {
        const d = dnaFor(seed, kind);
        expect(PALETTES.skin).toContain(d.skin);
        expect(PALETTES.hair).toContain(d.hair.color);
        expect(PALETTES.iris).toContain(d.eyes.iris);
        expect(PALETTES.shirt).toContain(d.outfit.shirt.color);
        expect(PALETTES.legs).toContain(d.outfit.legs.color);
        expect(PALETTES.shoes).toContain(d.outfit.shoes);
        expect(d.height).toBeGreaterThanOrEqual(0.96);
        expect(d.height).toBeLessThan(1.04);
      }
    }
  });

  it('keeps accessories compatible', () => {
    for (const kind of kinds) {
      for (const seed of seeds) {
        const { accessories } = dnaFor(seed, kind);
        expect(accessories.length).toBeLessThanOrEqual(2);
        expect(new Set(accessories).size).toBe(accessories.length);
        for (const a of accessories) expect(ACCESSORIES).toContain(a);
        expect(accessories.filter((a) => HEADWEAR.includes(a)).length).toBeLessThanOrEqual(1);
        expect(accessories.includes('headphones') && accessories.includes('catEarHood')).toBe(false);
      }
    }
  });

  it('dresses Claude and Kiro in their signature colours', () => {
    for (const seed of seeds) {
      const claude = dnaFor(seed, 'Claude');
      expect(claude.outfit.outer.style).not.toBe('none');
      expect(claude.outfit.outer.color).toBe(KIND_COLORS.claude);
      expect(claude.keychain).toBe(false);

      const kiro = dnaFor(seed, 'kiro');
      expect(kiro.outfit.outer.style).not.toBe('none');
      expect(kiro.outfit.outer.color).toBe(KIND_COLORS.kiro);
      expect(kiro.keychain).toBe(true);

      const other = dnaFor(seed, 'codex');
      expect(PALETTES.outerNeutral).toContain(other.outfit.outer.color);
      expect(PALETTES.accent).toContain(other.accent);
    }
  });

  it('normalises agent kinds', () => {
    expect(kindClass(' Claude ')).toBe('claude');
    expect(kindClass('KIRO')).toBe('kiro');
    expect(kindClass('codex')).toBe('other');
  });
});

describe('opencode workers', () => {
  it('get their own kind and signature look', () => {
    expect(kindClass('OpenCode')).toBe('opencode');
    for (let i = 0; i < 20; i++) {
      const dna = dnaFor(`/repo/${i}`, 'opencode');
      expect(dna.kind).toBe('opencode');
      expect(dna.outfit.outer.style).not.toBe('none');
      expect(dna.outfit.outer.color).toBe(KIND_COLORS.opencode);
      expect(dna.accent).toBe(KIND_ACCENTS.opencode);
      expect(dna.keychain).toBe(false);
    }
  });
});
