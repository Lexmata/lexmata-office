import { Color } from 'three';

/** Everything in the scene that follows the local clock. */
export type Lighting = {
  ambient: { color: string; intensity: number };
  hemisphere: { sky: string; ground: string; intensity: number };
  sun: { color: string; intensity: number; position: [number, number, number] };
  /** What the window shows. */
  sky: string;
  /** 0 by day, 1 at night: ceiling lamps and desk glow come up as daylight goes. */
  lamps: number;
};

type Key = { hour: number; ambient: [string, number]; hemi: [string, string, number]; sun: [string, number]; sky: string; lamps: number };

/** Keyframes through the day; the clock interpolates between neighbours. */
const KEYS: Key[] = [
  { hour: 0, ambient: ['#b9c2f0', 0.75], hemi: ['#8f9ad6', '#5a4f6e', 0.45], sun: ['#9fb0ff', 0.35], sky: '#27305a', lamps: 1 },
  { hour: 5.5, ambient: ['#c6c3ec', 0.8], hemi: ['#a3a6dc', '#6b5f74', 0.5], sun: ['#b4b8ff', 0.45], sky: '#3a4478', lamps: 1 },
  { hour: 7, ambient: ['#ffe1c7', 0.95], hemi: ['#ffd9b8', '#d1b8a0', 0.55], sun: ['#ffc48f', 1.6], sky: '#f6c49b', lamps: 0.4 },
  { hour: 9, ambient: ['#fff4e8', 1.1], hemi: ['#fff8ef', '#d9c7b3', 0.6], sun: ['#ffffff', 2.2], sky: '#bfe3f2', lamps: 0 },
  { hour: 16.5, ambient: ['#fff4e8', 1.1], hemi: ['#fff8ef', '#d9c7b3', 0.6], sun: ['#ffffff', 2.2], sky: '#bfe3f2', lamps: 0 },
  { hour: 18.5, ambient: ['#ffd6b8', 0.95], hemi: ['#ffc9a3', '#c9a58f', 0.55], sun: ['#ff9f6b', 1.5], sky: '#f29e7a', lamps: 0.5 },
  { hour: 20.5, ambient: ['#c3c0ee', 0.8], hemi: ['#9a9fdc', '#5f5470', 0.5], sun: ['#a8b4ff', 0.45], sky: '#2f3866', lamps: 1 },
  { hour: 24, ambient: ['#b9c2f0', 0.75], hemi: ['#8f9ad6', '#5a4f6e', 0.45], sun: ['#9fb0ff', 0.35], sky: '#27305a', lamps: 1 },
];

const a = new Color();
const b = new Color();
function mix(x: string, y: string, t: number): string {
  return `#${a.set(x).lerp(b.set(y), t).getHexString()}`;
}
const lerp = (x: number, y: number, t: number) => x + (y - x) * t;

/** Hours since local midnight, fractional. */
export const hourOf = (date: Date): number => date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;

/** Lighting for a local time of day, in hours (0–24). */
export function lightingAt(hour: number): Lighting {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]!.hour <= h) i++;
  const k0 = KEYS[i]!;
  const k1 = KEYS[i + 1]!;
  const t = (h - k0.hour) / (k1.hour - k0.hour);
  // The sun swings across the sky from morning (+x) to evening (-x); at night it's the moon, high and soft.
  const day = Math.min(1, Math.max(0, (h - 6) / 13));
  const isDay = h >= 6 && h <= 19.5;
  const position: [number, number, number] = isDay
    ? [lerp(9, -3, day), 6 + Math.sin(day * Math.PI) * 6, lerp(2, 7, day)]
    : [4, 11, 6];
  return {
    ambient: { color: mix(k0.ambient[0], k1.ambient[0], t), intensity: lerp(k0.ambient[1], k1.ambient[1], t) },
    hemisphere: {
      sky: mix(k0.hemi[0], k1.hemi[0], t),
      ground: mix(k0.hemi[1], k1.hemi[1], t),
      intensity: lerp(k0.hemi[2], k1.hemi[2], t),
    },
    sun: { color: mix(k0.sun[0], k1.sun[0], t), intensity: lerp(k0.sun[1], k1.sun[1], t), position },
    sky: mix(k0.sky, k1.sky, t),
    lamps: lerp(k0.lamps, k1.lamps, t),
  };
}
