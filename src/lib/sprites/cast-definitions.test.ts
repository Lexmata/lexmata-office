import { describe, expect, it } from 'vitest';
import cast from '../../../scripts/sprites/cast.json';

describe('sprite cast', () => {
  it('has an even mix of boys and girls in every kind', () => {
    for (const kind of ['claude', 'kiro', 'opencode', 'other']) {
      const members = cast.members.filter((m) => m.kind === kind);
      const girls = members.filter((m) => m.gender === 'female').length;
      const boys = members.filter((m) => m.gender === 'male').length;
      expect(girls + boys).toBe(members.length);
      expect(Math.abs(girls - boys)).toBeLessThanOrEqual(1);
    }
  });

  it('fills every placeholder in the prompt template', () => {
    expect(cast.template).toContain('{gender}');
    expect(cast.template).toContain('{description}');
    expect(new Set(cast.members.map((m) => m.id)).size).toBe(cast.members.length);
  });
});
