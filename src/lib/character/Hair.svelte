<script lang="ts">
  import { T } from '@threlte/core';
  import { DoubleSide } from 'three';
  import { toon } from '../office/toon';
  import type { HairStyle } from './dna';
  import { BODY, SPRING_PREFIX, type Vec3 } from './rig';
  import { fibonacciSphere, onSphere, shade } from './shapes';

  type Props = {
    style: HairStyle;
    color: string;
    /** A beanie or hood hides whatever sticks up above the cap. */
    covered?: boolean;
  };

  let { style, color, covered = false }: Props = $props();

  const R = BODY.headRadius;
  const TAU = Math.PI * 2;
  /** Half-width, in radians, of the face opening left in back-of-head shells. */
  const FACE_GAP = 0.78;

  const hasFringe = $derived(style !== 'buzz' && style !== 'spiky');
  const backLength = $derived(
    ({ bob: 0.68, long: 0.72, bun: 0.56, ponytail: 0.56, curly: covered ? 0.6 : 0, spiky: 0, buzz: 0 })[style] *
      Math.PI,
  );

  const fringe = [
    [-0.13, 0.125],
    [-0.045, 0.148],
    [0.045, 0.142],
    [0.13, 0.12],
  ].map(([x, y]) => onSphere(R * 1.02, x as number, y as number));

  // Spikes: [yaw, tilt from vertical]. Yaw 0 faces forward.
  const spikes: [number, number][] = [
    [0, 0.15],
    [Math.PI, 0.35],
    ...Array.from({ length: 9 }, (_, i): [number, number] => [0.25 + (i * TAU) / 9, 0.62 + (i % 2) * 0.32]),
  ];

  // Curls cover the top and back, leaving the face clear.
  const curls: Vec3[] = fibonacciSphere(46)
    .filter(([, y, z]) => y > -0.25 && !(z > 0.5 && y < 0.62))
    .map(([x, y, z]) => [x * R * 1.03, y * R * 1.03, z * R * 1.03]);

  const tint = $derived(shade(color, 0.92));
</script>

<!-- cap, tilted back so the hairline sits high at the front -->
<T.Mesh rotation.x={-0.3} castShadow material={toon(color)}>
  <T.SphereGeometry args={[R * (style === 'buzz' ? 1.015 : 1.05), 32, 16, 0, TAU, 0, Math.PI * 0.5]} />
</T.Mesh>

{#if backLength > 0}
  <T.Mesh castShadow material={toon(color, DoubleSide)}>
    <T.SphereGeometry args={[R * 1.1, 32, 18, Math.PI / 2 + FACE_GAP, TAU - 2 * FACE_GAP, 0, backLength]} />
  </T.Mesh>
{/if}

{#if hasFringe}
  {#each fringe as lock, i (i)}
    <T.Group position={lock.position} rotation={lock.rotation}>
      <T.Mesh scale={[1.15, 1.1, 0.5]} castShadow material={toon(color)}>
        <T.SphereGeometry args={[0.062, 14, 10]} />
      </T.Mesh>
    </T.Group>
  {/each}
{/if}

{#if style === 'spiky' && !covered}
  {#each spikes as [yaw, tilt], i (i)}
    <T.Group rotation.y={yaw}>
      <T.Group rotation.x={tilt}>
        <T.Mesh position.y={R * 0.98 + 0.07} castShadow material={toon(i % 3 ? color : tint)}>
          <T.ConeGeometry args={[0.072, 0.18, 6]} />
        </T.Mesh>
      </T.Group>
    </T.Group>
  {/each}
{:else if style === 'curly' && !covered}
  {#each curls as position, i (i)}
    <T.Mesh {position} castShadow material={toon(i % 4 ? color : tint)}>
      <T.SphereGeometry args={[0.072, 12, 8]} />
    </T.Mesh>
  {/each}
{:else if style === 'bun' && !covered}
  <T.Group name={`${SPRING_PREFIX}bun`} position={[0, 0.235, -0.14]}>
    <T.Mesh castShadow material={toon(color)}>
      <T.SphereGeometry args={[0.095, 18, 12]} />
    </T.Mesh>
  </T.Group>
{:else if style === 'ponytail'}
  <T.Group name={`${SPRING_PREFIX}ponytail`} position={[0, 0.03, -0.255]}>
    <T.Mesh material={toon(tint)}>
      <T.SphereGeometry args={[0.035, 12, 8]} />
    </T.Mesh>
    <T.Mesh position={[0, -0.12, -0.035]} rotation.x={0.25} castShadow material={toon(color)}>
      <T.CapsuleGeometry args={[0.065, 0.15, 6, 12]} />
    </T.Mesh>
  </T.Group>
{:else if style === 'long'}
  <T.Mesh position={[0, -0.25, -0.11]} scale={[1.25, 1, 0.45]} castShadow material={toon(color)}>
    <T.CapsuleGeometry args={[0.17, 0.2, 6, 16]} />
  </T.Mesh>
  {#each [-1, 1] as s (s)}
    <T.Mesh position={[0.205 * s, -0.15, 0.04]} castShadow material={toon(color)}>
      <T.CapsuleGeometry args={[0.05, 0.2, 4, 10]} />
    </T.Mesh>
  {/each}
{/if}
