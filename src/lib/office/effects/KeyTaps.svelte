<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Mesh, MeshBasicMaterial } from 'three';
  import { keystrokes } from '../../anim/typing';

  /** Little keycaps popping off the keyboard in time with each keystroke. */
  type Props = { position?: [number, number, number]; seed?: number };

  let { position = [0, 0, 0], seed = 0 }: Props = $props();

  const POOL = 6;
  const LIFE = 0.4;
  const COLORS = ['#ffffff', '#f6d8f0', '#d8ecff', '#fff2c4', '#d9f5e4', '#ffe0d1'];
  const caps: Mesh[] = [];
  /** Per cap: when it popped (or -Infinity) and where along the keyboard. */
  const born = new Float64Array(POOL).fill(-Infinity);
  const spot = new Float64Array(POOL);
  let next = 0;
  let last = performance.now() / 1000;

  useTask(() => {
    const now = performance.now() / 1000;
    for (const side of keystrokes(last, now, seed)) {
      const i = next++ % POOL;
      born[i] = now;
      // Left-hand keys on one half of the keyboard, right on the other.
      spot[i] = (side === 'left' ? -1 : 1) * (0.06 + ((next * 37) % 13) / 70);
    }
    last = now;
    for (let i = 0; i < caps.length; i++) {
      const m = caps[i]!;
      const age = (now - born[i]!) / LIFE;
      const alive = age >= 0 && age < 1;
      m.visible = alive;
      if (!alive) continue;
      m.position.set(spot[i]!, 0.02 + Math.sin(age * Math.PI * 0.85) * 0.09, (i % 3) * 0.02 - 0.02);
      m.rotation.set(age * 2, age * 3 * (i % 2 ? 1 : -1), 0);
      (m.material as MeshBasicMaterial).opacity = 1 - age * age;
    }
  });
</script>

<T.Group {position}>
  {#each { length: POOL } as _, i (i)}
    <T.Mesh oncreate={(m) => void (caps[i] = m)} visible={false}>
      <T.BoxGeometry args={[0.03, 0.012, 0.03]} />
      <T.MeshBasicMaterial color={COLORS[i]} transparent opacity={0} depthWrite={false} />
    </T.Mesh>
  {/each}
</T.Group>
