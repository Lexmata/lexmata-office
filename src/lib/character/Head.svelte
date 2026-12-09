<script lang="ts">
  import { T } from '@threlte/core';
  import { toon } from '../office/toon';
  import Accessories from './Accessories.svelte';
  import type { CharacterDna } from './dna';
  import type { Expression } from './expressions';
  import Face from './Face.svelte';
  import Hair from './Hair.svelte';
  import { BODY } from './rig';

  type Props = { dna: CharacterDna; expression: Expression };

  let { dna, expression }: Props = $props();

  const covered = $derived(dna.accessories.includes('beanie') || dna.accessories.includes('catEarHood'));
</script>

<!-- Slightly wide, slightly flat head. Everything on it shares the squash. -->
<T.Group position.y={BODY.headCenterY} scale={[1.04, 0.96, 0.97]}>
  <T.Mesh castShadow material={toon(dna.skin)}>
    <T.SphereGeometry args={[BODY.headRadius, 32, 24]} />
  </T.Mesh>
  {#each [-1, 1] as s (s)}
    <T.Mesh position={[BODY.headRadius * 0.98 * s, -0.03, 0]} scale={[0.45, 1, 0.75]} material={toon(dna.skin)}>
      <T.SphereGeometry args={[0.055, 12, 10]} />
    </T.Mesh>
  {/each}
  <Face {dna} {expression} />
  <Hair style={dna.hair.style} color={dna.hair.color} {covered} />
  <Accessories {dna} />
</T.Group>
