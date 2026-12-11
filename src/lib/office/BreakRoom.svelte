<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Group, Mesh } from 'three';
  import { damp } from '../anim/procedural';
  import type { ActorRegistry } from './actors';
  import Steam from './effects/Steam.svelte';
  import { PARTITION, TABLE, breakRoom, type Venue } from './fixtures';
  import type { Lounge } from './lounge';
  import { palette } from './palette';
  import { toon } from './toon';

  type Props = {
    size: number;
    lounge: Lounge;
    registry: ActorRegistry;
  };

  let { size, lounge, registry }: Props = $props();

  const WALL_H = 3.2;
  const COUNTER_H = 0.85;
  const FRIDGE = { w: 0.72, h: 1.72, d: 0.7 } as const;

  const b = $derived(breakRoom(size));
  const x0 = $derived(b.area.minX);
  const x1 = $derived(b.area.maxX);
  const z0 = $derived(b.area.minZ);
  const z1 = $derived(b.area.maxZ);
  const w = $derived(x1 - x0);
  const d = $derived(z1 - z0);
  /** The half-wall either side of the doorway, as z ranges. */
  const walls = $derived<[number, number][]>([
    [z0, b.doorway[0]],
    [b.doorway[1], z1],
  ]);

  /** Whether whoever holds `venue` is standing at it. */
  function using(venue: Venue): boolean {
    const id = lounge.holder(venue);
    const feet = id ? registry.feet.get(id) : undefined;
    if (!feet) return false;
    const [x, z] = b.spots[venue].spot;
    return Math.hypot(feet.x - x, feet.z - z) < 0.3;
  }

  // The fridge door swings open while someone is at it; the coffee machine steams while in use.
  let fridgeDoor = $state<Group>();
  let swing = 0;
  let brewing = $state(false);

  // The ping-pong ball: a rally between two players, keepy-uppy for one, at rest for none.
  let ball = $state<Mesh>();
  let t = 0;
  const RALLY_SECS = 0.95;
  useTask((dt) => {
    t += dt;
    swing = damp(swing, using('fridge') ? 1 : 0, 4, dt);
    if (fridgeDoor) fridgeDoor.rotation.y = swing * 1.7;
    const coffee = using('coffee');
    if (coffee !== brewing) brewing = coffee;

    if (!ball) return;
    const left = using('pingpongL');
    const right = using('pingpongR');
    const top = TABLE.height + 0.03;
    const [tx, tz] = b.table;
    // Each paddle is held to the player's right, a little over the table end.
    const paddleL = [b.spots.pingpongL.spot[0] + 0.3, b.spots.pingpongL.spot[1] - 0.16] as const;
    const paddleR = [b.spots.pingpongR.spot[0] - 0.3, b.spots.pingpongR.spot[1] + 0.16] as const;
    const hit = TABLE.height + 0.2;
    if (left && right) {
      const leg = Math.floor(t / RALLY_SECS);
      const u = (t % RALLY_SECS) / RALLY_SECS;
      const [from, to] = leg % 2 === 0 ? [paddleL, paddleR] : [paddleR, paddleL];
      // A low arc to a bounce three-quarters across, then up to the other paddle.
      const BOUNCE = 0.72;
      const y =
        u < BOUNCE
          ? hit + (top - hit) * (u / BOUNCE) + 0.22 * Math.sin((Math.PI * u) / BOUNCE)
          : top + (hit - top) * ((u - BOUNCE) / (1 - BOUNCE)) + 0.1 * Math.sin((Math.PI * (u - BOUNCE)) / (1 - BOUNCE));
      ball.position.set(from[0] + (to[0] - from[0]) * u, y, from[1] + (to[1] - from[1]) * u);
    } else if (left || right) {
      const [px, pz] = left ? paddleL : paddleR;
      ball.position.set(px, hit + 0.05 + Math.abs(Math.sin(t * 3.6)) * 0.32, pz);
    } else {
      ball.position.set(tx + 0.35, top, tz + 0.2);
    }
  });
</script>

<!-- floor: cool tiles, on a slab that meets the office's -->
<T.Mesh rotation.x={-Math.PI / 2} position={[x0 + w / 2, 0.001, z0 + d / 2]} receiveShadow material={toon('#dcebe6')}>
  <T.PlaneGeometry args={[w, d]} />
</T.Mesh>
{#each { length: Math.floor(w / 0.6) } as _, i (i)}
  <T.Mesh position={[x0 + (i + 1) * 0.6, 0.003, z0 + d / 2]} material={toon('#c8dcd5')}>
    <T.BoxGeometry args={[0.015, 0.002, d]} />
  </T.Mesh>
{/each}
{#each { length: Math.floor(d / 0.6) } as _, i (i)}
  <T.Mesh position={[x0 + w / 2, 0.003, z0 + (i + 1) * 0.6]} material={toon('#c8dcd5')}>
    <T.BoxGeometry args={[w, 0.002, 0.015]} />
  </T.Mesh>
{/each}
<T.Mesh position={[x0 + w / 2 + 0.075, -0.12, z0 + d / 2]} material={toon(palette.floorTrim)}>
  <T.BoxGeometry args={[w + 0.15, 0.2, d + 0.3]} />
</T.Mesh>

<!-- back wall, carrying on from the office's -->
<T.Mesh position={[x0 + w / 2, WALL_H / 2, z0]} receiveShadow material={toon(palette.wall)}>
  <T.BoxGeometry args={[w, WALL_H, 0.2]} />
</T.Mesh>
<T.Mesh position={[x0 + w / 2, 0.08, z0 + 0.12]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[w, 0.16, 0.05]} />
</T.Mesh>
<!-- a mint stripe at chair height, so the room reads as its own -->
<T.Mesh position={[x0 + w / 2, 1.15, z0 + 0.11]} material={toon('#a9d8c8')}>
  <T.BoxGeometry args={[w, 0.12, 0.02]} />
</T.Mesh>

<!-- the half-wall from the office, with a wooden cap, either side of the doorway -->
{#each walls as [a, c] (a)}
  <T.Mesh position={[x0, PARTITION.height / 2, (a + c) / 2]} castShadow receiveShadow material={toon(palette.wall)}>
    <T.BoxGeometry args={[PARTITION.thick, PARTITION.height, c - a]} />
  </T.Mesh>
  <T.Mesh position={[x0, PARTITION.height + 0.02, (a + c) / 2]} castShadow material={toon(palette.doorFrame)}>
    <T.BoxGeometry args={[PARTITION.thick + 0.06, 0.05, c - a + 0.04]} />
  </T.Mesh>
{/each}
<!-- a little planter on the half-wall -->
<T.Group position={[x0, PARTITION.height + 0.05, z0 + 1.4]}>
  <T.Mesh position.y={0.08} material={toon(palette.plantPot)}>
    <T.BoxGeometry args={[0.16, 0.16, 0.5]} />
  </T.Mesh>
  {#each [-0.15, 0, 0.15] as dz (dz)}
    <T.Mesh position={[0, 0.22, dz]} castShadow material={toon(palette.plant)}>
      <T.IcosahedronGeometry args={[0.1, 0]} />
    </T.Mesh>
  {/each}
</T.Group>

<!-- kitchenette: counter with cupboards, upper cabinets, coffee machine -->
<T.Group>
  {@const cw = b.counter.maxX - b.counter.minX}
  {@const cd = b.counter.maxZ - b.counter.minZ}
  {@const cx = b.counter.minX + cw / 2}
  {@const cz = b.counter.minZ + cd / 2 + 0.05}
  <T.Mesh position={[cx, (COUNTER_H - 0.04) / 2, cz]} castShadow receiveShadow material={toon('#f7f1e6')}>
    <T.BoxGeometry args={[cw, COUNTER_H - 0.04, cd - 0.1]} />
  </T.Mesh>
  <T.Mesh position={[cx, COUNTER_H - 0.02, cz]} castShadow material={toon('#c9a27e')}>
    <T.BoxGeometry args={[cw + 0.04, 0.04, cd - 0.06]} />
  </T.Mesh>
  {#each [0, 1, 2, 3] as i (i)}
    {@const px = b.counter.minX + cw * ((i + 0.5) / 4)}
    <T.Mesh position={[px, 0.42, cz + (cd - 0.1) / 2 + 0.005]} material={toon('#efe5d6')}>
      <T.BoxGeometry args={[cw / 4 - 0.05, 0.66, 0.01]} />
    </T.Mesh>
    <T.Mesh position={[px + 0.15 * (i % 2 ? -1 : 1), 0.62, cz + (cd - 0.1) / 2 + 0.02]} material={toon(palette.doorKnob)}>
      <T.BoxGeometry args={[0.03, 0.08, 0.02]} />
    </T.Mesh>
  {/each}
  <T.Mesh position={[cx, 2.05, z0 + 0.25]} castShadow material={toon('#f7f1e6')}>
    <T.BoxGeometry args={[cw, 0.6, 0.32]} />
  </T.Mesh>
  {#each [0, 1, 2] as i (i)}
    <T.Mesh position={[b.counter.minX + cw * ((i + 0.5) / 3), 2.05, z0 + 0.415]} material={toon('#efe5d6')}>
      <T.BoxGeometry args={[cw / 3 - 0.05, 0.52, 0.01]} />
    </T.Mesh>
  {/each}

  <!-- coffee machine -->
  <T.Group position={[b.coffee[0], COUNTER_H, b.coffee[1]]}>
    <T.Mesh position={[0, 0.2, -0.02]} castShadow material={toon('#3b3f4a')}>
      <T.BoxGeometry args={[0.3, 0.4, 0.26]} />
    </T.Mesh>
    <T.Mesh position={[0, 0.34, 0.12]} material={toon('#5a6070')}>
      <T.BoxGeometry args={[0.24, 0.1, 0.04]} />
    </T.Mesh>
    <T.Mesh position={[0.08, 0.34, 0.145]}>
      <T.SphereGeometry args={[0.015, 8, 6]} />
      <T.MeshBasicMaterial color={brewing ? '#7fe08a' : '#f25c5c'} />
    </T.Mesh>
    <T.Mesh position={[0, 0.03, 0.1]} material={toon('#5a6070')}>
      <T.BoxGeometry args={[0.2, 0.02, 0.12]} />
    </T.Mesh>
    <T.Mesh position={[0, 0.08, 0.1]} castShadow material={toon(palette.mug)}>
      <T.CylinderGeometry args={[0.04, 0.035, 0.08, 12]} />
    </T.Mesh>
    {#if brewing}
      <Steam position={[0, 0.13, 0.1]} />
    {/if}
  </T.Group>
  <!-- a fruit bowl at the other end -->
  <T.Group position={[b.counter.maxX - 0.45, COUNTER_H, cz]}>
    <T.Mesh position.y={0.04} material={toon('#9fc5e8')}>
      <T.CylinderGeometry args={[0.14, 0.09, 0.08, 16]} />
    </T.Mesh>
    {#each [['#f2994a', -0.05, 0], ['#7fbf7f', 0.05, 0.02], ['#f25c5c', 0, -0.05]] as [color, fx, fz] (color)}
      <T.Mesh position={[Number(fx), 0.1, Number(fz)]} material={toon(String(color))}>
        <T.SphereGeometry args={[0.045, 10, 8]} />
      </T.Mesh>
    {/each}
  </T.Group>
</T.Group>

<!-- refrigerator: freezer on top, a fridge door that swings open toward the room -->
<T.Group position={[b.fridge[0], 0, b.fridge[1] - 0.02]}>
  <T.Mesh position.y={FRIDGE.h / 2} castShadow receiveShadow material={toon('#eef3f6')}>
    <T.BoxGeometry args={[FRIDGE.w, FRIDGE.h, FRIDGE.d]} />
  </T.Mesh>
  <!-- the inside, seen when the door opens -->
  <T.Mesh position={[0, 0.6, FRIDGE.d / 2 + 0.001]}>
    <T.PlaneGeometry args={[FRIDGE.w - 0.08, 1.05]} />
    <T.MeshBasicMaterial color="#fff8dc" />
  </T.Mesh>
  {#each [0.35, 0.7] as y (y)}
    <T.Mesh position={[0, y, FRIDGE.d / 2 - 0.05]} material={toon('#d6e4ea')}>
      <T.BoxGeometry args={[FRIDGE.w - 0.1, 0.02, 0.1]} />
    </T.Mesh>
  {/each}
  <T.Mesh position={[-0.12, 0.42, FRIDGE.d / 2 - 0.08]} material={toon('#f2994a')}>
    <T.BoxGeometry args={[0.08, 0.12, 0.06]} />
  </T.Mesh>
  <T.Mesh position={[0.12, 0.79, FRIDGE.d / 2 - 0.08]} material={toon('#f7f7f7')}>
    <T.CylinderGeometry args={[0.04, 0.04, 0.16, 10]} />
  </T.Mesh>
  <!-- freezer door -->
  <T.Mesh position={[0, 1.42, FRIDGE.d / 2 + 0.025]} castShadow material={toon('#f7fafc')}>
    <T.BoxGeometry args={[FRIDGE.w, 0.56, 0.05]} />
  </T.Mesh>
  <T.Mesh position={[-FRIDGE.w / 2 + 0.08, 1.28, FRIDGE.d / 2 + 0.07]} material={toon('#b8c4cc')}>
    <T.BoxGeometry args={[0.03, 0.22, 0.03]} />
  </T.Mesh>
  <!-- fridge door, hinged on its right edge so it opens away from whoever is at it -->
  <T.Group bind:ref={fridgeDoor} position={[FRIDGE.w / 2, 0, FRIDGE.d / 2]}>
    <T.Mesh position={[-FRIDGE.w / 2, 0.6, 0.025]} castShadow material={toon('#f7fafc')}>
      <T.BoxGeometry args={[FRIDGE.w, 1.12, 0.05]} />
    </T.Mesh>
    <T.Mesh position={[-FRIDGE.w + 0.08, 0.95, 0.07]} material={toon('#b8c4cc')}>
      <T.BoxGeometry args={[0.03, 0.3, 0.03]} />
    </T.Mesh>
    <!-- magnets -->
    {#each [['#f28f8f', -0.2, 0.85], ['#7aa6c2', -0.38, 0.7], ['#f2d06b', -0.26, 0.55]] as [color, mx, my] (color)}
      <T.Mesh position={[Number(mx), Number(my), 0.055]} rotation.x={Math.PI / 2} material={toon(String(color))}>
        <T.CylinderGeometry args={[0.03, 0.03, 0.015, 12]} />
      </T.Mesh>
    {/each}
  </T.Group>
</T.Group>

<!-- ping-pong table -->
<T.Group position={[b.table[0], 0, b.table[1]]}>
  <T.Mesh position.y={TABLE.height - 0.025} castShadow receiveShadow material={toon('#2f7d5b')}>
    <T.BoxGeometry args={[TABLE.length, 0.05, TABLE.width]} />
  </T.Mesh>
  <!-- white edges and the centre line -->
  {#each [-1, 1] as s (s)}
    <T.Mesh position={[0, TABLE.height + 0.001, s * (TABLE.width / 2 - 0.015)]} material={toon('#ffffff')}>
      <T.BoxGeometry args={[TABLE.length, 0.002, 0.03]} />
    </T.Mesh>
    <T.Mesh position={[s * (TABLE.length / 2 - 0.015), TABLE.height + 0.001, 0]} material={toon('#ffffff')}>
      <T.BoxGeometry args={[0.03, 0.002, TABLE.width]} />
    </T.Mesh>
  {/each}
  <T.Mesh position={[0, TABLE.height + 0.001, 0]} material={toon('#ffffff')}>
    <T.BoxGeometry args={[TABLE.length, 0.002, 0.015]} />
  </T.Mesh>
  <!-- net -->
  <T.Mesh position={[0, TABLE.height + 0.06, 0]} material={toon('#f4f4f4')}>
    <T.BoxGeometry args={[0.015, 0.11, TABLE.width + 0.1]} />
  </T.Mesh>
  {#each [-1, 1] as s (s)}
    <T.Mesh position={[0, TABLE.height + 0.05, s * (TABLE.width / 2 + 0.06)]} material={toon('#3b3f4a')}>
      <T.BoxGeometry args={[0.03, 0.13, 0.03]} />
    </T.Mesh>
  {/each}
  <!-- legs -->
  {#each [[-1, -1], [1, -1], [-1, 1], [1, 1]] as [sx, sz] (`${sx}${sz}`)}
    <T.Mesh
      position={[sx! * (TABLE.length / 2 - 0.15), (TABLE.height - 0.05) / 2, sz! * (TABLE.width / 2 - 0.12)]}
      castShadow
      material={toon('#3b3f4a')}
    >
      <T.BoxGeometry args={[0.05, TABLE.height - 0.05, 0.05]} />
    </T.Mesh>
  {/each}
</T.Group>
<T.Mesh bind:ref={ball} castShadow material={toon('#ffffff')}>
  <T.SphereGeometry args={[0.03, 12, 10]} />
</T.Mesh>
