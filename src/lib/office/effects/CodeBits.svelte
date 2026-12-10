<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Mesh, MeshBasicMaterial } from 'three';

  /** Little glowing code fragments drifting up off a busy monitor. */
  type Props = { position?: [number, number, number] };

  let { position = [0, 0, 0] }: Props = $props();

  const BITS = 5;
  const COLORS = ['#5fa8d3', '#6fcf97', '#bb6bd9', '#f2c94c', '#56ccf2'];
  const bits: Mesh[] = [];
  const lane = Array.from({ length: BITS }, (_, i) => ((i * 7) % BITS) / (BITS - 1) - 0.5);
  let t = 0;
  useTask((dt) => {
    t += dt;
    for (let i = 0; i < bits.length; i++) {
      const life = (t * 0.35 + i / BITS) % 1;
      const m = bits[i]!;
      m.position.set(lane[i]! * 0.55, life * 0.55, Math.sin(t + i) * 0.03);
      (m.material as MeshBasicMaterial).opacity = Math.sin(life * Math.PI) * 0.9;
    }
  });
</script>

<T.Group {position}>
  {#each { length: BITS } as _, i (i)}
    <T.Mesh oncreate={(m) => void (bits[i] = m)}>
      <T.PlaneGeometry args={[0.035 + (i % 3) * 0.02, 0.022]} />
      <T.MeshBasicMaterial color={COLORS[i]} transparent opacity={0} depthWrite={false} />
    </T.Mesh>
  {/each}
</T.Group>
