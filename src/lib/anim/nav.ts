import type { Point, Rect } from '../office/fixtures';

/** Walkers' clearance around obstacles and walls. */
export const CLEARANCE = 0.22;

/**
 * A walkable grid over a floor made of one or more rectangles (a square room
 * centred on the origin, or rooms joined through doorways), with A* routing
 * and string-pulling, so walkers take short, natural paths around desks.
 */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly #min: Point;
  readonly #blocked: Uint8Array;

  constructor(
    /** The floor: a square room's size, or the rectangles walkers may stand in. */
    floor: number | readonly Rect[],
    obstacles: readonly Rect[],
    readonly cell = 0.2,
  ) {
    const areas: readonly Rect[] =
      typeof floor === 'number' ? [{ minX: -floor / 2, maxX: floor / 2, minZ: -floor / 2, maxZ: floor / 2 }] : floor;
    const minX = Math.min(...areas.map((a) => a.minX));
    const minZ = Math.min(...areas.map((a) => a.minZ));
    this.#min = [minX, minZ];
    this.cols = Math.max(1, Math.round((Math.max(...areas.map((a) => a.maxX)) - minX) / cell));
    this.rows = Math.max(1, Math.round((Math.max(...areas.map((a) => a.maxZ)) - minZ) / cell));
    this.#blocked = new Uint8Array(this.cols * this.rows);
    const onFloor = (x: number, z: number) => areas.some((a) => x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const [x, z] = this.center(c, r);
        // A walker's whole footprint must be on the floor, so doorways between areas stay open.
        const nearWall = !(
          onFloor(x - CLEARANCE, z - CLEARANCE) &&
          onFloor(x + CLEARANCE, z - CLEARANCE) &&
          onFloor(x - CLEARANCE, z + CLEARANCE) &&
          onFloor(x + CLEARANCE, z + CLEARANCE)
        );
        const hit = obstacles.some(
          (o) => x > o.minX - CLEARANCE && x < o.maxX + CLEARANCE && z > o.minZ - CLEARANCE && z < o.maxZ + CLEARANCE,
        );
        if (nearWall || hit) this.#blocked[r * this.cols + c] = 1;
      }
    }
  }

  center(c: number, r: number): Point {
    return [this.#min[0] + (c + 0.5) * this.cell, this.#min[1] + (r + 0.5) * this.cell];
  }

  cellOf([x, z]: Point): [number, number] {
    const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, v));
    return [
      clamp(Math.floor((x - this.#min[0]) / this.cell), this.cols),
      clamp(Math.floor((z - this.#min[1]) / this.cell), this.rows),
    ];
  }

  blocked(c: number, r: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return true;
    return this.#blocked[r * this.cols + c] === 1;
  }

  /** Whether a straight walk between two points crosses no blocked cell. */
  clear(a: Point, b: Point): boolean {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (this.cell * 0.5));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const [c, r] = this.cellOf([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (this.blocked(c, r)) return false;
    }
    return true;
  }

  /**
   * Shortest walkable path from `from` to `to`, as waypoints ending at `to`.
   * The start and end cells are treated as open, since chairs and doors sit
   * inside obstacles' clearance. Falls back to a straight line if no route exists.
   */
  path(from: Point, to: Point): Point[] {
    const [sc, sr] = this.cellOf(from);
    const [gc, gr] = this.cellOf(to);
    const n = this.cols;
    const total = this.cols * this.rows;
    const start = sr * n + sc;
    const goal = gr * n + gc;
    if (start === goal) return [to];

    const open = (i: number) => i === start || i === goal || this.#blocked[i] === 0;
    const g = new Float64Array(total).fill(Infinity);
    const came = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const h = (i: number) => {
      const dc = Math.abs((i % n) - gc);
      const dr = Math.abs(Math.floor(i / n) - gr);
      return Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr);
    };
    // A binary heap would be faster; rooms are small enough for a sorted frontier.
    const frontier: { i: number; f: number }[] = [{ i: start, f: h(start) }];
    g[start] = 0;

    while (frontier.length > 0) {
      let best = 0;
      for (let k = 1; k < frontier.length; k++) if (frontier[k]!.f < frontier[best]!.f) best = k;
      const { i } = frontier.splice(best, 1)[0]!;
      if (i === goal) break;
      if (closed[i]) continue;
      closed[i] = 1;
      const c = i % n;
      const r = Math.floor(i / n);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= n || nr >= this.rows) continue;
          const j = nr * n + nc;
          if (!open(j) || closed[j]) continue;
          // No cutting corners past a blocked cell.
          if (dc && dr && (!open(r * n + nc) || !open(nr * n + c))) continue;
          const cost = g[i]! + (dc && dr ? Math.SQRT2 : 1);
          if (cost < g[j]!) {
            g[j] = cost;
            came[j] = i;
            frontier.push({ i: j, f: cost + h(j) });
          }
        }
      }
    }

    if (came[goal] === -1) return [to];

    const cells: Point[] = [];
    for (let i = came[goal]!; i !== start && i !== -1; i = came[i]!) cells.push(this.center(i % n, Math.floor(i / n)));
    cells.reverse();
    return this.#smooth([from, ...cells, to]).slice(1);
  }

  /** String-pulling: drop waypoints that a straight line can skip. */
  #smooth(points: Point[]): Point[] {
    const out: Point[] = [points[0]!];
    let anchor = 0;
    while (anchor < points.length - 1) {
      let next = points.length - 1;
      while (next > anchor + 1 && !this.clear(points[anchor]!, points[next]!)) next--;
      out.push(points[next]!);
      anchor = next;
    }
    return out;
  }
}

/** Total length of a path walked from `from`. */
export function pathLength(from: Point, path: readonly Point[]): number {
  let length = 0;
  let prev = from;
  for (const p of path) {
    length += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  return length;
}
