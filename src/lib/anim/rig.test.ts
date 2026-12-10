import { describe, expect, it } from 'vitest';
import {
  JOINT_CHILDREN,
  JOINT_NAMES,
  jointOffset,
  jointParent,
  jointRotation,
  restRotation,
  type JointName,
} from './rig';

describe('rig', () => {
  it('has 20 joints, all reaching the root', () => {
    expect(JOINT_NAMES).toHaveLength(20);
    for (const name of JOINT_NAMES) {
      let current: JointName | null = name;
      let depth = 0;
      while (current && current !== 'root') {
        current = jointParent(current);
        depth++;
        expect(depth).toBeLessThan(10);
      }
      expect(current).toBe('root');
    }
  });

  it('keeps limbs on their own side', () => {
    expect(jointParent('hand.L')).toBe('forearm.L');
    expect(jointParent('shoulder.R')).toBe('chest');
    expect(jointParent('thigh.L')).toBe('hips');
  });

  it('mirrors left and right', () => {
    for (const limb of ['shoulder', 'thigh'] as const) {
      const [lx, ly, lz] = jointOffset(`${limb}.L`);
      expect(jointOffset(`${limb}.R`)).toEqual([-lx, ly, lz]);
      const [rx, ry, rz] = restRotation(`${limb}.L`);
      expect(restRotation(`${limb}.R`)).toEqual([rx, -ry, -rz]);
    }
  });

  it('lists every non-root joint as exactly one child', () => {
    const listed = Object.values(JOINT_CHILDREN).flat();
    expect(listed).toHaveLength(JOINT_NAMES.length - 1);
    expect(new Set(listed).size).toBe(listed.length);
    expect(JOINT_CHILDREN.chest).toEqual(['neck', 'shoulder.L', 'shoulder.R']);
  });

  it('adds pose deltas to the rest rotation', () => {
    const rest = restRotation('shoulder.L');
    expect(jointRotation('shoulder.L', { 'shoulder.L': [0.5, 0, 0] })).toEqual([
      rest[0] + 0.5,
      rest[1],
      rest[2],
    ]);
    expect(jointRotation('head')).toEqual([0, 0, 0]);
  });
});
