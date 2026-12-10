<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Group } from 'three';
  import type { TrophyKind } from '../state/tally';
  import { toon } from './toon';

  type Props = { position?: [number, number, number]; trophies: TrophyKind[] };

  let { position = [0, 0, 0], trophies }: Props = $props();

  const COLOR: Record<TrophyKind, string> = {
    bronze: '#c98a55',
    silver: '#cfd6de',
    gold: '#f2c94c',
    star: '#f7a8d0',
  };
  const SLOTS = 4;

  // The newest trophy spins for a moment when it arrives.
  let spinner = $state<Group>();
  let spin = 0;
  let seen = 0;
  useTask((dt) => {
    if (trophies.length !== seen) {
      if (trophies.length > seen) spin = Math.PI * 4;
      seen = trophies.length;
    }
    if (!spinner || spin <= 0) return;
    spin = Math.max(0, spin - dt * 9);
    spinner.rotation.y = spin;
  });
</script>

<T.Group {position}>
  <T.Mesh castShadow receiveShadow material={toon('#a97c55')}>
    <T.BoxGeometry args={[1.3, 0.06, 0.3]} />
  </T.Mesh>
  {#each [-0.55, 0.55] as x (x)}
    <T.Mesh position={[x, -0.1, -0.08]} material={toon('#8a6f5a')}>
      <T.BoxGeometry args={[0.04, 0.18, 0.12]} />
    </T.Mesh>
  {/each}
  {#each { length: SLOTS } as _, i (i)}
    {@const kind = trophies[i]}
    {@const x = -0.45 + i * 0.3}
    {#if kind}
      {#snippet cup(k: TrophyKind)}
        <T.Mesh position.y={0.05} castShadow material={toon('#6b5a4a')}>
          <T.BoxGeometry args={[0.14, 0.05, 0.14]} />
        </T.Mesh>
        <T.Mesh position.y={0.12} material={toon(COLOR[k])}>
          <T.CylinderGeometry args={[0.02, 0.03, 0.1, 10]} />
        </T.Mesh>
        {#if k === 'star'}
          <T.Mesh position.y={0.27} rotation.z={Math.PI / 2} castShadow material={toon(COLOR[k])}>
            <T.CylinderGeometry args={[0.1, 0.1, 0.04, 5]} />
          </T.Mesh>
        {:else}
          <T.Mesh position.y={0.25} castShadow material={toon(COLOR[k])}>
            <T.CylinderGeometry args={[0.09, 0.04, 0.16, 16]} />
          </T.Mesh>
          {#each [-1, 1] as s (s)}
            <T.Mesh position={[0.09 * s, 0.26, 0]} rotation.z={Math.PI / 2} material={toon(COLOR[k])}>
              <T.TorusGeometry args={[0.035, 0.01, 6, 12, Math.PI]} />
            </T.Mesh>
          {/each}
        {/if}
      {/snippet}
      {#if i === trophies.length - 1}
        <T.Group bind:ref={spinner} position.x={x}>{@render cup(kind)}</T.Group>
      {:else}
        <T.Group position.x={x}>{@render cup(kind)}</T.Group>
      {/if}
    {/if}
  {/each}
</T.Group>
