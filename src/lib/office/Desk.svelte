<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Snippet } from 'svelte';
  import { AdditiveBlending, type Group } from 'three';
  import type { WorkerStatus } from '../state/types';
  import { palette } from './palette';
  import { SCREEN } from './status';
  import { toon } from './toon';

  type Props = {
    position?: [number, number, number];
    rotation?: number;
    /** Status of whoever sits here; the screen is off for an empty desk. */
    status?: WorkerStatus | null;
    /** Finished papers stacked in the outbox tray. */
    papers?: number;
    /** Whoever sits here, rendered in desk space (chair at +z, monitor at -z). */
    children?: Snippet;
  };

  let { position = [0, 0, 0], rotation = 0, status = null, papers = 0, children }: Props = $props();

  const screen = $derived(SCREEN[status ?? 'off']);

  // A new paper drops into the outbox when the count goes up.
  let drop = $state<Group>();
  let dropY = 0;
  let shownPapers = 0;
  useTask((dt) => {
    if (papers > shownPapers) dropY = 0.45;
    shownPapers = papers;
    if (dropY <= 0 || !drop) return;
    dropY = Math.max(0, dropY - dt * 1.6);
    drop.position.y = dropY;
    drop.rotation.y = dropY * 2;
  });

  // Lines of "code" scrolling up the screen while working.
  const LINES = 7;
  const widths = Array.from({ length: LINES }, (_, i) => 0.18 + ((i * 37) % 11) / 30);
  const indents = Array.from({ length: LINES }, (_, i) => ((i * 5) % 3) * 0.04);
  let code = $state<Group>();
  let scroll = 0;
  useTask(
    (dt) => {
      if (!code) return;
      scroll = (scroll + dt * 0.09) % (0.34 / LINES);
      code.position.y = scroll;
    },
    { running: () => status === 'working' },
  );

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
    <T.Mesh position={[0, 0.42, 0.027]}>
      <T.PlaneGeometry args={[0.7, 0.38]} />
      <T.MeshBasicMaterial color={screen.color} />
    </T.Mesh>
    {#if status === 'working'}
      <T.Group position={[-0.3, 0.42, 0.029]}>
        <T.Group bind:ref={code}>
          {#each widths as w, i (i)}
            {@const y = 0.15 - (i * 0.34) / LINES}
            {#if y > -0.16}
              <T.Mesh position={[indents[i]! + w / 2, y, 0]}>
                <T.PlaneGeometry args={[w, 0.016]} />
                <T.MeshBasicMaterial color={i % 3 === 0 ? '#5fa8d3' : i % 3 === 1 ? '#3d7d6c' : '#b07cc6'} />
              </T.Mesh>
            {/if}
          {/each}
        </T.Group>
      </T.Group>
    {/if}
    {#if screen.glow > 0}
      <!-- soft glow spilling forward from the screen -->
      <T.Mesh position={[0, 0.42, 0.06]}>
        <T.PlaneGeometry args={[1.05, 0.7]} />
        <T.MeshBasicMaterial
          color={screen.color}
          transparent
          opacity={screen.glow}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </T.Mesh>
    {/if}
  </T.Group>

  <!-- keyboard and mug -->
  <T.Mesh position={[0, 0.8, 0.1]} castShadow material={toon(palette.keyboard)}>
    <T.BoxGeometry args={[0.55, 0.03, 0.18]} />
  </T.Mesh>
  <T.Mesh position={[0.55, 0.85, 0.05]} castShadow material={toon(palette.mug)}>
    <T.CylinderGeometry args={[0.06, 0.055, 0.13, 16]} />
  </T.Mesh>

  <!-- outbox tray with finished papers -->
  <T.Group position={[-0.58, 0.79, 0.12]} rotation.y={0.15}>
    <T.Mesh position.y={0.015} castShadow material={toon(palette.tray)}>
      <T.BoxGeometry args={[0.3, 0.03, 0.22]} />
    </T.Mesh>
    {#each { length: papers } as _, i (i)}
      {#if i === papers - 1}
        <T.Group position.y={0.034 + i * 0.008}>
          <T.Group bind:ref={drop}>
            <T.Mesh material={toon('#ffffff')}>
              <T.BoxGeometry args={[0.21, 0.006, 0.15]} />
            </T.Mesh>
          </T.Group>
        </T.Group>
      {:else}
        <T.Mesh position.y={0.034 + i * 0.008} rotation.y={(i % 3) * 0.05 - 0.05} material={toon('#ffffff')}>
          <T.BoxGeometry args={[0.21, 0.006, 0.15]} />
        </T.Mesh>
      {/if}
    {/each}
  </T.Group>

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
