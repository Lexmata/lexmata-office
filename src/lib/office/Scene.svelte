<script lang="ts">
  import { T } from '@threlte/core';
  import { OrbitControls } from '@threlte/extras';
  import Desk from './Desk.svelte';
  import Room from './Room.svelte';

  // A 2x2 pod of desks facing each other.
  const pod: { position: [number, number, number]; rotation: number }[] = [
    { position: [-0.85, 0, -0.55], rotation: Math.PI },
    { position: [0.85, 0, -0.55], rotation: Math.PI },
    { position: [-0.85, 0, 0.55], rotation: 0 },
    { position: [0.85, 0, 0.55], rotation: 0 },
  ];
</script>

<T.OrthographicCamera makeDefault position={[12, 12, 12]} zoom={85} near={-50} far={200}>
  <OrbitControls
    enableDamping
    target={[0, 0.5, 0]}
    minZoom={25}
    maxZoom={160}
    minPolarAngle={Math.PI / 5}
    maxPolarAngle={Math.PI / 3}
    minAzimuthAngle={Math.PI / 8}
    maxAzimuthAngle={(3 * Math.PI) / 8}
  />
</T.OrthographicCamera>

<T.AmbientLight intensity={1.1} color="#fff4e8" />
<T.HemisphereLight args={['#fff8ef', '#d9c7b3', 0.6]} />
<T.DirectionalLight
  position={[6, 10, 4]}
  intensity={2.2}
  castShadow
  shadow.mapSize={[2048, 2048]}
  shadow.camera.left={-7}
  shadow.camera.right={7}
  shadow.camera.top={7}
  shadow.camera.bottom={-7}
  shadow.bias={-0.0005}
/>

<Room />

<T.Group position={[0.5, 0, 0.5]}>
  {#each pod as desk, i (i)}
    <Desk position={desk.position} rotation={desk.rotation} />
  {/each}
</T.Group>
