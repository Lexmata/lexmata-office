import { Color, DataTexture, MeshToonMaterial, NearestFilter, RedFormat } from 'three';

/** Brightness levels of the shared cel-shading ramp, darkest first. */
export const TOON_STEPS = [110, 175, 225, 255] as const;

let gradient: DataTexture | undefined;

/** One-pixel-high ramp texture shared by every toon material. */
export function toonGradient(): DataTexture {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array(TOON_STEPS), TOON_STEPS.length, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

const cache = new Map<string, MeshToonMaterial>();

/** Cached toon material for a colour, so identical props share one material. */
export function toon(color: string): MeshToonMaterial {
  const key = new Color(color).getHexString();
  let material = cache.get(key);
  if (!material) {
    material = new MeshToonMaterial({ color: `#${key}`, gradientMap: toonGradient() });
    cache.set(key, material);
  }
  return material;
}
