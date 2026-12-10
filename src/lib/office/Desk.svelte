<script lang="ts">
  import { T } from '@threlte/core';
  import type { Snippet } from 'svelte';
  import { palette } from './palette';
  import { toon } from './toon';

  type Props = {
    position?: [number, number, number];
    rotation?: number;
    /** Whoever sits here, rendered in desk space (chair at +z, monitor at -z). */
    children?: Snippet;
  };

  let { position = [0, 0, 0], rotation = 0, children }: Props = $props();

  const legs: [number, number][] = [
    [-0.7, -0.35],
    [0.7, -0.35],
    [-0.7, 0.35],
    [0.7, 0.35],
  ];
</script>

<T.Group {position} rotation.y={rotation}>
  <!-- desk top -->
  <T.Mesh position.y={0.75} castShadow receiveShadow material={toon(palette.deskTop)}>
    <T.BoxGeometry args={[1.6, 0.08, 0.9]} />
  </T.Mesh>
  {#each legs as [x, z] (`${x}:${z}`)}
    <T.Mesh position={[x, 0.37, z]} castShadow material={toon(palette.deskLeg)}>
      <T.CylinderGeometry args={[0.04, 0.04, 0.74, 10]} />
    </T.Mesh>
  {/each}

  <!-- monitor -->
  <T.Group position={[0, 0.79, -0.25]}>
    <T.Mesh position.y={0.05} castShadow material={toon(palette.monitor)}>
      <T.CylinderGeometry args={[0.14, 0.16, 0.03, 16]} />
    </T.Mesh>
    <T.Mesh position.y={0.17} castShadow material={toon(palette.monitor)}>
      <T.BoxGeometry args={[0.05, 0.22, 0.05]} />
    </T.Mesh>
    <T.Mesh position.y={0.42} castShadow material={toon(palette.monitor)}>
      <T.BoxGeometry args={[0.78, 0.46, 0.05]} />
    </T.Mesh>
    <T.Mesh position={[0, 0.42, 0.027]} material={toon(palette.screen)}>
      <T.PlaneGeometry args={[0.7, 0.38]} />
    </T.Mesh>
  </T.Group>

  <!-- keyboard and mug -->
  <T.Mesh position={[0, 0.8, 0.1]} castShadow material={toon(palette.keyboard)}>
    <T.BoxGeometry args={[0.55, 0.03, 0.18]} />
  </T.Mesh>
  <T.Mesh position={[0.55, 0.85, 0.05]} castShadow material={toon(palette.mug)}>
    <T.CylinderGeometry args={[0.06, 0.055, 0.13, 16]} />
  </T.Mesh>

  <!-- chair -->
  <T.Group position={[0, 0, 0.75]}>
    <T.Mesh position.y={0.47} castShadow material={toon(palette.chair)}>
      <T.BoxGeometry args={[0.55, 0.08, 0.5]} />
    </T.Mesh>
    <T.Mesh position={[0, 0.8, 0.23]} castShadow material={toon(palette.chair)}>
      <T.BoxGeometry args={[0.52, 0.55, 0.07]} />
    </T.Mesh>
    <T.Mesh position.y={0.23} castShadow material={toon(palette.chairBase)}>
      <T.CylinderGeometry args={[0.04, 0.04, 0.44, 10]} />
    </T.Mesh>
    <T.Mesh position.y={0.03} castShadow material={toon(palette.chairBase)}>
      <T.CylinderGeometry args={[0.28, 0.28, 0.04, 5]} />
    </T.Mesh>
  </T.Group>

  {@render children?.()}
</T.Group>
