import { Euler, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fibonacciSphere, onSphere, shade, span } from './shapes';

describe('shapes', () => {
  it('places features on the sphere surface facing outward', () => {
    const { position, rotation } = onSphere(0.24, 0.09, -0.03);
    expect(new Vector3(...position).length()).toBeCloseTo(0.24, 6);
    const normal = new Vector3(0, 0, 1).applyEuler(new Euler(...rotation));
    expect(normal.toArray().map((v) => +v.toFixed(6))).toEqual(
      new Vector3(...position).normalize().toArray().map((v) => +v.toFixed(6)),
    );
  });

  it('lifts features off the surface', () => {
    const { position } = onSphere(0.24, 0, 0, 0.01);
    expect(position[2]).toBeCloseTo(0.25, 6);
  });

  it('spans a Y-aligned mesh between two points', () => {
    const { position, rotation, length } = span([0, 0, 0], [0.3, 0.4, 0]);
    expect(length).toBeCloseTo(0.5, 6);
    expect(position).toEqual([0.15, 0.2, 0]);
    const tip = new Vector3(0, length / 2, 0).applyEuler(new Euler(...rotation));
    expect(tip.x + position[0]).toBeCloseTo(0.3, 6);
    expect(tip.y + position[1]).toBeCloseTo(0.4, 6);
  });

  it('spreads unit points over the sphere', () => {
    const points = fibonacciSphere(50);
    expect(points).toHaveLength(50);
    for (const p of points) expect(new Vector3(...p).length()).toBeCloseTo(1, 6);
  });

  it('darkens colours', () => {
    expect(shade('#808080', 0.5)).not.toBe('#808080');
    expect(shade('#ffffff', 1)).toBe('#ffffff');
  });
});
