<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import { Color, DoubleSide, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry } from 'three';

  type Props = { position?: [number, number, number] };

  let { position = [0, 0, 0] }: Props = $props();

  const COUNT = 48;
  const LIFE = 2.6;
  const COLORS = ['#f2994a', '#f2c94c', '#6fcf97', '#56ccf2', '#bb6bd9', '#eb5757'];

  const mesh = new InstancedMesh(new PlaneGeometry(0.05, 0.03), new MeshBasicMaterial({ side: DoubleSide }), COUNT);
  const parts = Array.from({ length: COUNT }, (_, i) => {
    const a = Math.random() * Math.PI * 2;
    const up = 2.2 + Math.random() * 1.6;
    const out = 0.6 + Math.random() * 0.9;
    mesh.setColorAt(i, new Color(COLORS[i % COLORS.length]!));
    return {
      x: 0,
      y: 0,
      z: 0,
      vx: Math.cos(a) * out,
      vy: up,
      vz: Math.sin(a) * out,
      sx: Math.random() * 10 - 5,
      sy: Math.random() * 10 - 5,
      sz: Math.random() * 10 - 5,
    };
  });
  const dummy = new Object3D();
  let age = 0;

  useTask(
    (dt) => {
      age += dt;
      for (let i = 0; i < COUNT; i++) {
        const q = parts[i]!;
        // Gravity, with heavy drag so the pieces flutter down.
        const drag = Math.exp(-2.2 * dt);
        q.vy = Math.max(q.vy - 6 * dt, -0.6);
        q.vx *= drag;
        q.vz *= drag;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
        dummy.position.set(q.x, Math.max(q.y, -1.2), q.z);
        dummy.rotation.set(q.sx * age, q.sy * age, q.sz * age);
        dummy.scale.setScalar(Math.max(0, 1 - Math.max(0, age - LIFE + 0.6) / 0.6));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = age < LIFE;
    },
    { running: () => age < LIFE },
  );
</script>

<T.Group {position}>
  <T is={mesh} frustumCulled={false} />
</T.Group>
