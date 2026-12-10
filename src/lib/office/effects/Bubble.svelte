<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Group } from 'three';
  import { toon } from '../toon';

  type Props = {
    kind: 'alert' | 'check';
    position?: [number, number, number];
  };

  let { kind, position = [0, 0, 0] }: Props = $props();

  const color = $derived(kind === 'alert' ? '#f2994a' : '#6fcf97');

  let group = $state<Group>();
  let t = Math.random() * 10;
  let pop = 0;
  useTask((dt) => {
    if (!group) return;
    t += dt;
    pop = Math.min(1, pop + dt * 4);
    // Pop in with a little overshoot, then bob; alerts bob faster to nag.
    const overshoot = 1 + Math.sin(pop * Math.PI) * 0.25;
    const speed = kind === 'alert' ? 4.5 : 2;
    group.scale.setScalar(pop * overshoot);
    group.position.y = Math.sin(t * speed) * 0.05;
    group.rotation.y = Math.sin(t * 1.3) * 0.25;
  });
</script>

<T.Group {position}>
  <T.Group bind:ref={group}>
    <!-- bubble with a little tail -->
    <T.Mesh castShadow material={toon('#ffffff')}>
      <T.SphereGeometry args={[0.16, 20, 14]} />
    </T.Mesh>
    <T.Mesh position={[0.05, -0.15, 0]} rotation.z={0.5} material={toon('#ffffff')}>
      <T.ConeGeometry args={[0.05, 0.09, 8]} />
    </T.Mesh>
    {#if kind === 'alert'}
      <T.Group position.z={0.13}>
        <T.Mesh position.y={0.035} material={toon(color)}>
          <T.CapsuleGeometry args={[0.022, 0.08, 4, 8]} />
        </T.Mesh>
        <T.Mesh position.y={-0.075} material={toon(color)}>
          <T.SphereGeometry args={[0.024, 10, 8]} />
        </T.Mesh>
      </T.Group>
    {:else}
      <T.Group position={[-0.01, -0.01, 0.13]}>
        <T.Mesh position={[-0.035, 0, 0]} rotation.z={0.8} material={toon(color)}>
          <T.CapsuleGeometry args={[0.02, 0.05, 4, 8]} />
        </T.Mesh>
        <T.Mesh position={[0.03, 0.035, 0]} rotation.z={-0.6} material={toon(color)}>
          <T.CapsuleGeometry args={[0.02, 0.1, 4, 8]} />
        </T.Mesh>
      </T.Group>
    {/if}
  </T.Group>
</T.Group>
