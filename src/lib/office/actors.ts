import { Vector3 } from 'three';
import { fnv1a } from '../character/prng';

/**
 * Where every actor currently is, shared between actors (for glancing at
 * neighbours) and the scene (for opening the door). Plain, non-reactive maps:
 * actors write to it every frame.
 */
export class ActorRegistry {
  readonly heads = new Map<string, { pod: string; pos: Vector3 }>();
  readonly feet = new Map<string, Vector3>();

  update(id: string, pod: string, head: Vector3, feet: Vector3): void {
    const h = this.heads.get(id);
    if (h) {
      h.pod = pod;
      h.pos.copy(head);
    } else {
      this.heads.set(id, { pod, pos: head.clone() });
    }
    const f = this.feet.get(id);
    if (f) f.copy(feet);
    else this.feet.set(id, feet.clone());
  }

  remove(id: string): void {
    this.heads.delete(id);
    this.feet.delete(id);
  }

  /** A podmate's head for `id` to glance at, chosen by a stable hash so each has a favourite. */
  neighbour(id: string, pod: string): Vector3 | null {
    const mates = [...this.heads.entries()].filter(([other, h]) => other !== id && h.pod === pod);
    if (mates.length === 0) return null;
    mates.sort(([a], [b]) => a.localeCompare(b));
    return mates[fnv1a(id) % mates.length]![1].pos;
  }

  /** Whether anyone is within `radius` of a floor point. */
  near(x: number, z: number, radius: number): boolean {
    for (const f of this.feet.values()) if (Math.hypot(f.x - x, f.z - z) < radius) return true;
    return false;
  }
}
