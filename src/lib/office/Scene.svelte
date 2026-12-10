<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import { OrbitControls, interactivity } from '@threlte/extras';
  import { onMount } from 'svelte';
  import { Vector3 } from 'three';
  import { NavGrid } from '../anim/nav';
  import { appearance } from '../state/appearance.svelte';
  import { trophiesFor } from '../state/tally';
  import { tally } from '../state/tally.svelte';
  import { workerStore } from '../state/workers.svelte';
  import type { Worker } from '../state/types';
  import Actor from './Actor.svelte';
  import { ActorRegistry } from './actors';
  import { fixtures, obstacles } from './fixtures';
  import { hourOf, lightingAt } from './lighting';
  import { layoutPods, roomSizeFor, type Pod as PodLayout } from './layout';
  import Pod from './Pod.svelte';
  import Room from './Room.svelte';
  import TrophyShelf from './TrophyShelf.svelte';
  import Whiteboard from './Whiteboard.svelte';

  interactivity();

  // Light follows the local clock; `?hour=21` pins it, for checking the night look.
  const pinned = Number.parseFloat(new URLSearchParams(location.search).get('hour') ?? '');
  let hour = $state(Number.isFinite(pinned) ? pinned : hourOf(new Date()));
  onMount(() => {
    if (Number.isFinite(pinned)) return;
    const timer = setInterval(() => (hour = hourOf(new Date())), 30_000);
    return () => clearInterval(timer);
  });
  const light = $derived(lightingAt(hour));

  let connectedAt = performance.now();
  onMount(() => {
    connectedAt = performance.now();
    void appearance.load();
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
  const nav = $derived(new NavGrid(roomSize, obstacles(shown, roomSize)));

  type ActorInfo = { id: string; worker: Worker; pod: PodLayout; desk: number; seed: string; seated: boolean };

  /**
   * Everyone drawn in the office: current workers, plus workers who have left
   * the store but are still walking out. Not reactive itself; `actors` reads it.
   */
  const known = new Map<string, ActorInfo>();
  /** Ids that finished walking out; `departures` bumps so `actors` re-runs. */
  const departed = new Set<string>();
  let departures = $state(0);

  const actors = $derived.by(() => {
    void departures;
    const list: (ActorInfo & { removed: boolean })[] = [];
    const present = new Set<string>();
    // Workers already there in the first moments are seated; later ones walk in.
    const settling = performance.now() - connectedAt < 2500;
    for (const pod of pods) {
      for (const seat of pod.seats) {
        const id = seat.worker.id;
        present.add(id);
        departed.delete(id);
        const prev = known.get(id);
        const info: ActorInfo = { id, worker: seat.worker, pod, desk: seat.desk, seed: seat.seed, seated: prev?.seated ?? settling };
        known.set(id, info);
        list.push({ ...info, removed: false });
      }
    }
    for (const [id, info] of known) {
      if (present.has(id)) continue;
      if (departed.has(id)) {
        known.delete(id);
        continue;
      }
      list.push({ ...info, removed: true });
    }
    return list;
  });

  const registry = new ActorRegistry();

  $effect(() => {
    if (workerStore.mode !== 'connecting') tally.observe(workerStore.workers.values());
  });
  const place = $derived(fixtures(roomSize));

  // The door swings open while anyone is near it.
  let doorOpen = $state(false);
  useTask(() => {
    const f = fixtures(roomSize);
    const open = registry.near(f.door.position[0], f.door.position[1], 1.4);
    if (open !== doorOpen) doorOpen = open;
  });

  let cursor = $state<Vector3 | null>(null);
  const lifted = new Vector3();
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

<T.AmbientLight intensity={light.ambient.intensity} color={light.ambient.color} />
<T.HemisphereLight
  color={light.hemisphere.sky}
  groundColor={light.hemisphere.ground}
  intensity={light.hemisphere.intensity}
/>
<T.DirectionalLight
  position={light.sun.position}
  color={light.sun.color}
  intensity={light.sun.intensity}
  castShadow
  shadow.mapSize={[2048, 2048]}
  shadow.camera.left={-half}
  shadow.camera.right={half}
  shadow.camera.top={half}
  shadow.camera.bottom={-half}
  shadow.bias={-0.0005}
/>

<Room
  size={roomSize}
  sky={light.sky}
  {doorOpen}
  onfloormove={(p) => (cursor = lifted.set(p.x, 1.1, p.z).clone())}
  onfloorleave={() => (cursor = null)}
/>

<Whiteboard position={place.whiteboard} count={tally.total} />
<TrophyShelf position={place.trophies} trophies={trophiesFor(tally.total)} />

{#each shown as pod (pod.key)}
  <Pod {pod} lamps={light.lamps} />
{/each}

{#each actors as actor (actor.id)}
  <Actor
    id={actor.id}
    worker={actor.worker}
    pod={actor.pod}
    desk={actor.desk}
    seed={actor.seed}
    removed={actor.removed}
    seated={actor.seated}
    {roomSize}
    {nav}
    {registry}
    {cursor}
    ongone={(id) => {
      departed.add(id);
      departures++;
    }}
  />
{/each}
