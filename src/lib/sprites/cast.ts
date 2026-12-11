import { SRGBColorSpace, TextureLoader, type Texture } from 'three';
import manifestJson from './cast/manifest.json';
import { FRAMES, type CastEntry, type FrameName } from './frames';
import type { KindClass } from './kinds';

type ManifestEntry = {
  kind: KindClass;
  name: string;
  gender?: 'male' | 'female';
  /** Height of the keyboard's top edge in the typing frame, 0 at the feet to 1 at the top. */
  hands?: number;
  frames: Partial<Record<FrameName, { w: number; h: number; seated?: boolean }>>;
};
const manifest = manifestJson as Record<string, ManifestEntry>;

/** Every frame image, bundled by Vite. */
const urls = import.meta.glob('./cast/*/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export type SpriteFrame = { url: string; w: number; h: number; seated?: boolean };
export type SpriteCast = CastEntry & { frames: Record<FrameName, SpriteFrame>; hands?: number };

/** Cast members with a complete set of frames. */
export const CAST: SpriteCast[] = Object.entries(manifest)
  .flatMap(([id, entry]) => {
    const frames = {} as Record<FrameName, SpriteFrame>;
    for (const name of FRAMES) {
      const size = entry.frames[name];
      const url = urls[`./cast/${id}/${name}.webp`];
      if (!size || !url) return [];
      frames[name] = { url, ...size };
    }
    return [{ id, kind: entry.kind, name: entry.name, frames, ...(entry.hands !== undefined ? { hands: entry.hands } : {}) }];
  })
  .sort((a, b) => a.id.localeCompare(b.id));

export const castById = (id: string): SpriteCast | undefined => CAST.find((c) => c.id === id);

const loader = new TextureLoader();
const textures = new Map<string, Texture>();

/** Shared texture for a frame image. */
export function frameTexture(url: string): Texture {
  let texture = textures.get(url);
  if (!texture) {
    texture = loader.load(url);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    textures.set(url, texture);
  }
  return texture;
}
