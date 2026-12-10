import { describe, expect, it } from 'vitest';
import { FRAMES, castFor, frameFor, spriteView, type CastEntry } from './frames';
import { POSES, type PoseName } from '../anim/poses';

const AZ = Math.PI / 4; // the office camera sits at +x +z

describe('spriteView', () => {
  it('shows the front of a worker facing the camera', () => {
    expect(spriteView(AZ, AZ)).toEqual({ back: false, flip: false });
  });

  it('shows the back of a worker facing away', () => {
    expect(spriteView(AZ + Math.PI, AZ).back).toBe(true);
  });

  it('mirrors front frames for workers facing screen-right', () => {
    // Facing +x is screen-right-ish for a camera at +x +z; facing +z is screen-left.
    expect(spriteView(Math.PI / 2, AZ)).toEqual({ back: false, flip: true });
    expect(spriteView(0, AZ)).toEqual({ back: false, flip: false });
  });
});

describe('frameFor', () => {
  it('has a front and back frame for every pose', () => {
    for (const pose of Object.keys(POSES) as PoseName[]) {
      expect(FRAMES).toContain(frameFor(pose, false));
      expect(FRAMES).toContain(frameFor(pose, true));
      expect(frameFor(pose, true).startsWith('back')).toBe(true);
    }
  });
});

describe('castFor', () => {
  const cast: CastEntry[] = [
    { id: 'claude-a', kind: 'claude', name: 'A' },
    { id: 'claude-b', kind: 'claude', name: 'B' },
    { id: 'kiro-a', kind: 'kiro', name: 'C' },
  ];

  it('is stable for a seed and picks from the right kind', () => {
    const one = castFor(cast, '/repo/x', 'claude');
    expect(one).toEqual(castFor(cast, '/repo/x', 'claude'));
    expect(one!.kind).toBe('claude');
    expect(castFor(cast, '/repo/x', 'Kiro')!.id).toBe('kiro-a');
  });

  it('falls back to anyone for kinds without a cast', () => {
    expect(castFor(cast, '/repo/x', 'codex')).not.toBeNull();
    expect(castFor([], '/repo/x', 'claude')).toBeNull();
  });

  it('spreads seeds across the cast', () => {
    const ids = new Set(Array.from({ length: 40 }, (_, i) => castFor(cast, `/repo/${i}`, 'claude')!.id));
    expect(ids.size).toBe(2);
  });
});
