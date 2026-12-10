<script lang="ts">
  import { T } from '@threlte/core';
  import { DoubleSide } from 'three';
  import { toon } from '../office/toon';
  import type { CharacterDna } from './dna';
  import { BODY } from './rig';
  import { onSphere, shade, span } from './shapes';

  type Props = { dna: CharacterDna };

  let { dna }: Props = $props();

  const R = BODY.headRadius;
  const TAU = Math.PI * 2;
  const has = $derived(new Set(dna.accessories));
  const hoodColor = $derived(dna.outfit.outer.style === 'none' ? dna.accent : dna.outfit.outer.color);

  const lenses = [1, -1].map((s) => ({ s, ...onSphere(R, 0.092 * s, -0.035, 0.03) }));
  const bridge = span(
    [lenses[1]!.position[0] + 0.058, lenses[1]!.position[1] + 0.005, lenses[1]!.position[2]],
    [lenses[0]!.position[0] - 0.058, lenses[0]!.position[1] + 0.005, lenses[0]!.position[2]],
  );
  const frame = '#3a3340';
  const gold = '#e8c26a';

  // Where the beanie's dome meets its folded brim.
  const BEANIE_THETA = Math.PI * 0.47;
  const beanieR = R * 1.12;
</script>

{#if has.has('glasses')}
  <T.Group userData={{ noOutline: true }}>
    {#each lenses as lens (lens.s)}
      <T.Mesh position={lens.position} rotation={lens.rotation} material={toon(frame)}>
        <T.TorusGeometry args={[0.058, 0.0075, 8, 24]} />
      </T.Mesh>
    {/each}
    <T.Mesh position={bridge.position} rotation={bridge.rotation} material={toon(frame)}>
      <T.CapsuleGeometry args={[0.006, bridge.length, 2, 6]} />
    </T.Mesh>
  </T.Group>
{/if}

{#if has.has('headphones')}
  <T.Mesh castShadow material={toon('#3b3f4a')}>
    <T.TorusGeometry args={[R * 1.12, 0.018, 8, 32, Math.PI]} />
  </T.Mesh>
  {#each [-1, 1] as s (s)}
    <T.Group position={[R * 1.06 * s, -0.01, 0]} rotation.z={Math.PI / 2}>
      <T.Mesh castShadow material={toon(dna.accent)}>
        <T.CylinderGeometry args={[0.075, 0.075, 0.055, 20]} />
      </T.Mesh>
      <T.Mesh position.y={-0.03 * s} material={toon('#3b3f4a')}>
        <T.CylinderGeometry args={[0.06, 0.06, 0.012, 20]} />
      </T.Mesh>
    </T.Group>
  {/each}
{/if}

{#if has.has('beanie')}
  <T.Group rotation.x={-0.22}>
    <T.Mesh castShadow material={toon(dna.accent)}>
      <T.SphereGeometry args={[beanieR, 32, 12, 0, TAU, 0, BEANIE_THETA]} />
    </T.Mesh>
    <T.Mesh
      position.y={beanieR * Math.cos(BEANIE_THETA)}
      rotation.x={Math.PI / 2}
      castShadow
      material={toon(shade(dna.accent, 0.88))}
    >
      <T.TorusGeometry args={[beanieR * Math.sin(BEANIE_THETA), 0.035, 8, 32]} />
    </T.Mesh>
    <T.Mesh position.y={beanieR + 0.035} castShadow material={toon('#fbf7f0')}>
      <T.IcosahedronGeometry args={[0.05, 1]} />
    </T.Mesh>
  </T.Group>
{/if}

{#if has.has('catEarHood')}
  <T.Mesh castShadow material={toon(hoodColor, DoubleSide)}>
    <T.SphereGeometry args={[R * 1.2, 32, 18, Math.PI / 2 + 1, TAU - 2, 0, Math.PI * 0.78]} />
  </T.Mesh>
  {#each [-1, 1] as s (s)}
    <T.Group position={[0.15 * s, 0.25, -0.02]} rotation.z={-0.45 * s}>
      <T.Mesh castShadow material={toon(hoodColor)}>
        <T.ConeGeometry args={[0.075, 0.14, 4]} />
      </T.Mesh>
      <T.Mesh position={[0, -0.012, 0.035]} scale.z={0.4} material={toon('#f5b8c4')}>
        <T.ConeGeometry args={[0.045, 0.09, 4]} />
      </T.Mesh>
    </T.Group>
  {/each}
{/if}

{#if has.has('bandana')}
  <T.Group position.y={0.07} rotation.x={-0.3}>
    <T.Mesh rotation.x={Math.PI / 2} castShadow material={toon(dna.accent)}>
      <T.TorusGeometry args={[R * 1.03, 0.026, 8, 32]} />
    </T.Mesh>
    <T.Group position.z={-R * 1.07}>
      <T.Mesh material={toon(dna.accent)}>
        <T.SphereGeometry args={[0.03, 10, 8]} />
      </T.Mesh>
      {#each [-1, 1] as s (s)}
        <T.Mesh position={[0.025 * s, -0.05, -0.01]} rotation.z={0.35 * s} material={toon(dna.accent)}>
          <T.CapsuleGeometry args={[0.016, 0.06, 3, 6]} />
        </T.Mesh>
      {/each}
    </T.Group>
  </T.Group>
{/if}

{#if has.has('earring')}
  <T.Mesh position={[R * 1.0, -0.095, 0.01]} rotation.y={Math.PI / 2} material={toon(gold)}>
    <T.TorusGeometry args={[0.018, 0.005, 6, 14]} />
  </T.Mesh>
{/if}
