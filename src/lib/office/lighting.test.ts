import { describe, expect, it } from 'vitest';
import { hourOf, lightingAt } from './lighting';

describe('lightingAt', () => {
  it('is bright with lamps off at midday', () => {
    const l = lightingAt(12);
    expect(l.sun.intensity).toBeCloseTo(2.2);
    expect(l.lamps).toBe(0);
    expect(l.sky).toBe('#bfe3f2');
  });

  it('is dim with lamps on at night', () => {
    const l = lightingAt(23);
    expect(l.sun.intensity).toBeLessThan(0.5);
    expect(l.lamps).toBe(1);
  });

  it('wraps around midnight smoothly', () => {
    expect(lightingAt(24)).toEqual(lightingAt(0));
    expect(lightingAt(-1)).toEqual(lightingAt(23));
    const before = lightingAt(23.99).ambient.intensity;
    const after = lightingAt(0.01).ambient.intensity;
    expect(Math.abs(before - after)).toBeLessThan(0.01);
  });

  it('changes gradually through dusk', () => {
    let prev = lightingAt(16.5).sun.intensity;
    for (let h = 16.6; h <= 20.5; h += 0.1) {
      const now = lightingAt(h).sun.intensity;
      expect(Math.abs(now - prev)).toBeLessThan(0.15);
      prev = now;
    }
  });

  it('reads the local hour from a date', () => {
    expect(hourOf(new Date(2026, 0, 1, 13, 30))).toBeCloseTo(13.5);
  });
});
