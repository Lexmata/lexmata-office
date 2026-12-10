<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Group, Mesh } from 'three';
  import { toon } from '../toon';

  type Props = { position?: [number, number, number] };

  let { position = [0, 0, 0] }: Props = $props();

  const PUFFS: [number, number, number, number][] = [
    [0, 0, 0, 0.16],
    [-0.15, -0.03, 0.02, 0.12],
    [0.15, -0.03, -0.02, 0.12],
    [0.06, 0.08, 0.03, 0.11],
    [-0.07, 0.06, -0.04, 0.1],
  ];
  const DROPS = 6;
  const drops: Mesh[] = [];
  const offsets = Array.from({ length: DROPS }, (_, i) => [((i * 53) % 7) / 7 - 0.45, ((i * 31) % 5) / 5 - 0.4] as const);

  let cloud = $state<Group>();
  let t = 0;
  useTask((dt) => {
    t += dt;
    if (cloud) cloud.position.x = Math.sin(t * 0.8) * 0.04;
    for (let i = 0; i < drops.length; i++) {
      const fall = ((t * 1.4 + i / DROPS) % 1);
      const d = drops[i]!;
      d.position.y = -0.12 - fall * 0.55;
      d.scale.setScalar(1 - fall * 0.5);
    }
  });
</script>

<T.Group {position}>
  <T.Group bind:ref={cloud}>
    {#each PUFFS as [x, y, z, r], i (i)}
      <T.Mesh position={[x, y, z]} castShadow material={toon('#a7adb8')}>
        <T.SphereGeometry args={[r, 14, 10]} />
      </T.Mesh>
    {/each}
  </T.Group>
  {#each offsets as [x, z], i (i)}
    <T.Mesh position={[x * 0.5, -0.12, z * 0.3]} oncreate={(m) => void (drops[i] = m)} material={toon('#7fb2e5')}>
      <T.CapsuleGeometry args={[0.012, 0.04, 3, 6]} />
    </T.Mesh>
  {/each}
</T.Group>
