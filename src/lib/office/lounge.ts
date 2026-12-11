import { fnv1a } from '../anim/prng';
import { VENUES, type Venue } from './fixtures';

/**
 * Who is using what in the break room: one agent per venue (each end of the
 * ping-pong table, the coffee machine, the fridge). Plain and non-reactive;
 * actors claim a venue when their break is due and release it on the way back.
 */
export class Lounge {
  readonly #claims = new Map<Venue, string>();

  /**
   * Gives `id` a free venue, or null when the break room is full. Someone
   * waiting at the table gets a partner first; otherwise the pick follows the
   * actor's seed and how many breaks it has had, so it varies between visits.
   */
  claim(id: string, seed: number, visit = 0): Venue | null {
    const held = this.venueOf(id);
    if (held) return held;
    const free = VENUES.filter((v) => !this.#claims.has(v));
    if (free.length === 0) return null;
    const waiting = this.#claims.has('pingpongL') !== this.#claims.has('pingpongR');
    const partner = free.find((v) => v.startsWith('pingpong'));
    const venue = waiting && partner ? partner : free[fnv1a(`${seed}|${visit}`) % free.length]!;
    this.#claims.set(venue, id);
    return venue;
  }

  release(id: string): void {
    for (const [venue, holder] of this.#claims) if (holder === id) this.#claims.delete(venue);
  }

  venueOf(id: string): Venue | null {
    for (const [venue, holder] of this.#claims) if (holder === id) return venue;
    return null;
  }

  holder(venue: Venue): string | null {
    return this.#claims.get(venue) ?? null;
  }
}
