import { describe, expect, it } from 'vitest';
import { VENUES } from './fixtures';
import { Lounge } from './lounge';

describe('Lounge', () => {
  it('gives each venue to one agent and says when the room is full', () => {
    const lounge = new Lounge();
    const got = ['a', 'b', 'c', 'd'].map((id, i) => lounge.claim(id, i * 17));
    expect(new Set(got)).toEqual(new Set(VENUES));
    expect(lounge.claim('e', 3)).toBeNull();
    lounge.release('b');
    expect(lounge.claim('e', 3)).toBe(got[1]);
  });

  it('keeps the venue an agent already holds', () => {
    const lounge = new Lounge();
    const first = lounge.claim('a', 1);
    expect(lounge.claim('a', 99, 5)).toBe(first);
    expect(lounge.venueOf('a')).toBe(first);
    expect(lounge.holder(first!)).toBe('a');
  });

  it('sends the next agent to partner someone waiting at the table', () => {
    for (let seed = 0; seed < 40; seed++) {
      const lounge = new Lounge();
      // Find a seed whose first pick is one end of the table.
      const first = lounge.claim('a', seed);
      if (!first?.startsWith('pingpong')) continue;
      const second = lounge.claim('b', seed + 1);
      expect(second).toBe(first === 'pingpongL' ? 'pingpongR' : 'pingpongL');
    }
  });
});
