<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Mesh, MeshBasicMaterial } from 'three';

  type Props = { position?: [number, number, number] };

  let { position = [0, 0, 0] }: Props = $props();

  const PUFFS = 3;
  const puffs: Mesh[] = [];
  let t = 0;
  useTask((dt) => {
    t += dt;
    for (let i = 0; i < puffs.length; i++) {
      const life = (t * 0.45 + i / PUFFS) % 1;
      const m = puffs[i]!;
      m.position.set(Math.sin(t * 2 + i * 2) * 0.02, life * 0.3, 0);
      m.scale.setScalar(0.5 + life);
      (m.material as MeshBasicMaterial).opacity = 0.55 * Math.sin(life * Math.PI);
    }
  });
</script>

<T.Group {position}>
  {#each { length: PUFFS } as _, i (i)}
    <T.Mesh oncreate={(m) => void (puffs[i] = m)}>
      <T.SphereGeometry args={[0.025, 10, 8]} />
      <T.MeshBasicMaterial color="#ffffff" transparent opacity={0} depthWrite={false} />
    </T.Mesh>
  {/each}
</T.Group>
