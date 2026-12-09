<script lang="ts">
  import { T } from '@threlte/core';
  import { tick } from 'svelte';
  import type { Group } from 'three';
  import BodyPart from './BodyPart.svelte';
  import type { CharacterDna } from './dna';
  import { EXPRESSIONS, type Expression, type ExpressionName } from './expressions';
  import Head from './Head.svelte';
  import { addOutlines } from './outline';
  import Rig from './Rig.svelte';
  import type { JointName, Pose, Vec3 } from './rig';

  type Props = {
    dna: CharacterDna;
    expression?: ExpressionName | Expression;
    position?: Vec3;
    rotation?: number;
    /** Extra scale on top of the DNA's height. */
    scale?: number;
    pose?: Pose;
    outline?: boolean;
    joints?: Partial<Record<JointName, Group>>;
  };

  let {
    dna,
    expression = 'content',
    position = [0, 0, 0],
    rotation = 0,
    scale = 1,
    pose,
    outline = true,
    joints = $bindable(),
  }: Props = $props();

  const face = $derived(typeof expression === 'string' ? EXPRESSIONS[expression] : expression);

  let root = $state<Group>();

  // Outline whatever the DNA rendered once Threlte has attached it.
  $effect(() => {
    void dna;
    const group = root;
    if (!group || !outline) return;
    void tick().then(() => addOutlines(group));
  });
</script>

<T.Group bind:ref={root} {position} rotation.y={rotation}>
  <Rig scale={dna.height * scale} {pose} bind:joints>
    {#snippet part(name)}
      <BodyPart joint={name} {dna} />
      {#if name === 'head'}
        <Head {dna} expression={face} />
      {/if}
    {/snippet}
  </Rig>
</T.Group>
