<script lang="ts">
  import { T } from '@threlte/core';
  import { OrbitControls } from '@threlte/extras';
  import { onMount } from 'svelte';
  import { workerStore } from '../state/workers.svelte';
  import { layoutPods, roomSizeFor, type Pod as PodLayout } from './layout';
  import Pod from './Pod.svelte';
  import Room from './Room.svelte';

  onMount(() => {
    const stop = workerStore.connect();
    return () => void stop.then((fn) => fn());
  });

  const pods = $derived(layoutPods(workerStore.workers.values()));
  // An empty pod keeps the office from looking abandoned before anyone arrives.
  const shown = $derived<PodLayout[]>(
    pods.length > 0 ? pods : [{ key: 'empty', name: 'No agents yet', host: 'local', position: [0, 0, 0], seats: [] }],
  );
  const roomSize = $derived(roomSizeFor(shown.length));
  const half = $derived(roomSize / 2 + 1);
</script>

<T.OrthographicCamera makeDefault position={[12, 12, 12]} zoom={(85 * 9) / roomSize} near={-50} far={200}>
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
  shadow.camera.left={-half}
  shadow.camera.right={half}
  shadow.camera.top={half}
  shadow.camera.bottom={-half}
  shadow.bias={-0.0005}
/>

<Room size={roomSize} />

{#each shown as pod (pod.key)}
  <Pod {pod} />
{/each}
