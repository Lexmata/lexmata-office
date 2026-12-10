<script lang="ts">
  import { T } from '@threlte/core';
  import { palette } from './palette';
  import { toon } from './toon';

  type Props = { size?: number };

  let { size = 9 }: Props = $props();

  const wallHeight = 3.2;
  const half = $derived(size / 2);
</script>

<!-- floor -->
<T.Mesh rotation.x={-Math.PI / 2} receiveShadow material={toon(palette.floor)}>
  <T.PlaneGeometry args={[size, size]} />
</T.Mesh>
<!-- base slab sits just below the floor plane to avoid z-fighting -->
<T.Mesh position={[0, -0.12, 0]} material={toon(palette.floorTrim)}>
  <T.BoxGeometry args={[size + 0.3, 0.2, size + 0.3]} />
</T.Mesh>

<!-- back wall (-z) with a window -->
<T.Group position={[0, wallHeight / 2, -half]}>
  <T.Mesh receiveShadow material={toon(palette.wall)}>
    <T.BoxGeometry args={[size, wallHeight, 0.2]} />
  </T.Mesh>
  <T.Mesh position={[1.5, 0.3, 0.11]} material={toon(palette.windowFrame)}>
    <T.BoxGeometry args={[2.6, 1.6, 0.04]} />
  </T.Mesh>
  <T.Mesh position={[1.5, 0.3, 0.135]} material={toon(palette.sky)}>
    <T.PlaneGeometry args={[2.4, 1.4]} />
  </T.Mesh>
  <T.Mesh position={[1.5, 0.3, 0.14]} material={toon(palette.windowFrame)}>
    <T.BoxGeometry args={[0.06, 1.4, 0.02]} />
  </T.Mesh>
</T.Group>

<!-- left wall (-x) -->
<T.Mesh position={[-half, wallHeight / 2, 0]} receiveShadow material={toon(palette.wall)}>
  <T.BoxGeometry args={[0.2, wallHeight, size]} />
</T.Mesh>

<!-- skirting -->
<T.Mesh position={[0, 0.08, -half + 0.12]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[size, 0.16, 0.05]} />
</T.Mesh>
<T.Mesh position={[-half + 0.12, 0.08, 0]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[0.05, 0.16, size]} />
</T.Mesh>

<!-- plant in the corner -->
<T.Group position={[-half + 0.7, 0, -half + 0.7]}>
  <T.Mesh position.y={0.25} castShadow material={toon(palette.plantPot)}>
    <T.CylinderGeometry args={[0.25, 0.2, 0.5, 16]} />
  </T.Mesh>
  <T.Mesh position.y={0.85} castShadow material={toon(palette.plant)}>
    <T.IcosahedronGeometry args={[0.45, 1]} />
  </T.Mesh>
</T.Group>

<!-- water cooler -->
<T.Group position={[-half + 0.6, 0, 2]}>
  <T.Mesh position.y={0.55} castShadow material={toon(palette.coolerBody)}>
    <T.BoxGeometry args={[0.45, 1.1, 0.45]} />
  </T.Mesh>
  <T.Mesh position.y={1.35} castShadow material={toon(palette.cooler)}>
    <T.CylinderGeometry args={[0.18, 0.18, 0.5, 16]} />
  </T.Mesh>
</T.Group>
