import { describe, expect, it } from 'vitest';
import { TOON_STEPS, toon, toonGradient } from './toon';

describe('toon materials', () => {
  it('reuses one material per colour', () => {
    expect(toon('#ff0000')).toBe(toon('#FF0000'));
    expect(toon('#ff0000')).not.toBe(toon('#00ff00'));
  });

  it('shares a single stepped gradient', () => {
    const gradient = toonGradient();
    expect(toon('#123456').gradientMap).toBe(gradient);
    expect(gradient.image.width).toBe(TOON_STEPS.length);
  });

  it('orders gradient steps from dark to light', () => {
    const sorted = [...TOON_STEPS].sort((a, b) => a - b);
    expect([...TOON_STEPS]).toEqual(sorted);
  });
});
