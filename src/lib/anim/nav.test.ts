import { describe, expect, it } from 'vitest';
import { fixtures, obstacles, standSpot, type Point, type Rect } from '../office/fixtures';
import { layoutPods, roomSizeFor } from '../office/layout';
import { demoWorkers } from '../state/demo';
import { NavGrid, pathLength } from './nav';

const inside = ([x, z]: Point, o: Rect) => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ;

/** Samples every segment of a walked path. */
function samples(from: Point, path: readonly Point[]): Point[] {
  const out: Point[] = [];
  let prev = from;
  for (const p of path) {
    for (let t = 0; t <= 1; t += 0.05) out.push([prev[0] + (p[0] - prev[0]) * t, prev[1] + (p[1] - prev[1]) * t]);
    prev = p;
  }
  return out;
}

describe('NavGrid', () => {
  it('walks straight when nothing is in the way', () => {
    const grid = new NavGrid(9, []);
    expect(grid.path([-3, 0], [3, 0])).toEqual([[3, 0]]);
  });

  it('routes around a wall of desks', () => {
    const wall: Rect = { minX: -0.5, maxX: 0.5, minZ: -3, maxZ: 3 };
    const grid = new NavGrid(9, [wall]);
    const path = grid.path([-2, 0], [2, 0]);
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual([2, 0]);
    for (const p of samples([-2, 0], path)) expect(inside(p, wall)).toBe(false);
    expect(pathLength([-2, 0], path)).toBeGreaterThan(4);
  });

  it('reaches every desk of the demo office from the door without crossing a desk', () => {
    const pods = layoutPods(demoWorkers(0));
    const size = roomSizeFor(pods.length);
    const rects = obstacles(pods, size);
    const grid = new NavGrid(size, rects);
    const door = fixtures(size).door.spawn;
    const desks = rects.slice(0, pods.length * 4);
    for (const pod of pods) {
      for (const seat of pod.seats) {
        const goal = standSpot(pod, seat.desk);
        const path = grid.path(door, goal);
        expect(path.at(-1)).toEqual(goal);
        for (const p of samples(door, path)) for (const d of desks) expect(inside(p, d)).toBe(false);
      }
    }
  });

  it('falls back to a straight line when boxed in', () => {
    const box: Rect = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
    const grid = new NavGrid(9, [box]);
    // Both ends are open cells, but the goal is sealed inside the box's clearance ring.
    expect(grid.path([-3, -3], [0, 0])).toEqual([[0, 0]]);
  });
});
