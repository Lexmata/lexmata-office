<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { HTML, OrbitControls, interactivity } from '@threlte/extras';
  import { onMount } from 'svelte';
  import { Color, Vector3 } from 'three';
  import { NavGrid } from '../anim/nav';
  import { appearance } from '../state/appearance.svelte';
  import { trophiesFor } from '../state/tally';
  import { tally } from '../state/tally.svelte';
  import { workerStore } from '../state/workers.svelte';
  import type { Worker } from '../state/types';
  import Actor from './Actor.svelte';
  import { ActorRegistry } from './actors';
  import BreakRoom from './BreakRoom.svelte';
  import { BREAK_W, fixtures, floorAreas, obstacles } from './fixtures';
  import { Lounge } from './lounge';
  import { hourOf, lightingAt } from './lighting';
  import { layoutPods, roomSizeFor, type Pod as PodLayout } from './layout';
  import Pod from './Pod.svelte';
  import Room from './Room.svelte';
  import { toon } from './toon';
  import TrophyShelf from './TrophyShelf.svelte';
  import Whiteboard from './Whiteboard.svelte';

  type Props = {
    /** The mini office: only busy pods, on a floating floor, with no walls or furniture. */
    mini?: boolean;
  };

  let { mini = false }: Props = $props();

  interactivity();
  const { size: viewport } = useThrelte();

  // Light follows the local clock; `?hour=21` pins it, for checking the night look.
  const pinned = Number.parseFloat(new URLSearchParams(location.search).get('hour') ?? '');
  let hour = $state(Number.isFinite(pinned) ? pinned : hourOf(new Date()));
  onMount(() => {
    if (Number.isFinite(pinned)) return;
    const timer = setInterval(() => (hour = hourOf(new Date())), 30_000);
    return () => clearInterval(timer);
  });
  const light = $derived(lightingAt(hour));
  // Sprites ignore scene lights, so dim and cool them toward night by hand.
  const tint = $derived(`#${new Color('#ffffff').lerp(new Color('#a9aedb'), light.lamps * 0.75).getHexString()}`);

  let connectedAt = performance.now();
  onMount(() => {
    connectedAt = performance.now();
    void appearance.load();
    const stop = workerStore.connect();
    return () => void stop.then((fn) => fn());
  });

  const BUSY = new Set(['working', 'needsInput', 'done', 'error']);
  const visible = $derived(
    mini ? [...workerStore.workers.values()].filter((w) => BUSY.has(w.status)) : [...workerStore.workers.values()],
  );
  const pods = $derived(layoutPods(visible));
  // An empty pod keeps the office from looking abandoned before anyone arrives.
  const shown = $derived<PodLayout[]>(
    pods.length > 0 || mini ? pods : [{ key: 'empty', name: 'No agents yet', host: 'local', position: [0, 0, 0], seats: [] }],
  );
  const roomSize = $derived(roomSizeFor(shown.length));
  // Shadows cover the office and the break room beside it.
  const half = $derived(roomSize / 2 + (mini ? 1 : BREAK_W + 1));
  const nav = $derived(new NavGrid(mini ? roomSize : floorAreas(roomSize), obstacles(shown, roomSize)));
  const lounge = new Lounge();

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
    const settling = mini || performance.now() - connectedAt < 2500;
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
      if (departed.has(id) || mini) {
        known.delete(id);
        continue;
      }
      list.push({ ...info, removed: true });
    }
    return list;
  });

  const registry = new ActorRegistry();

  $effect(() => {
    if (!mini && workerStore.mode !== 'connecting') tally.observe(workerStore.workers.values());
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

<T.OrthographicCamera
  makeDefault
  position={[12, 12, 12]}
  zoom={mini
    ? Math.min($viewport.width, $viewport.height) / (Math.max(roomSize - 2, 4) * 1.25)
    : (85 * 9) / (roomSize + BREAK_W * 0.55)} near={-50} far={200}>
  <OrbitControls
    enableDamping
    target={[mini ? 0 : BREAK_W / 2, 0.5, 0]}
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

{#if mini}
  <!-- a floating floor plate, sized to the busy pods -->
  {@const plate = roomSize - 2}
  <T.Mesh position.y={-0.06} receiveShadow material={toon('#e9d8c4')}>
    <T.BoxGeometry args={[plate, 0.12, plate]} />
  </T.Mesh>
  {#if pods.length === 0}
    <HTML position={[0, 0.5, 0]} center pointerEvents="none">
      <div class="quiet">All quiet</div>
    </HTML>
  {/if}
{:else}
  <Room
    size={roomSize}
    sky={light.sky}
    {doorOpen}
    onfloormove={(p) => (cursor = lifted.set(p.x, 1.1, p.z).clone())}
    onfloorleave={() => (cursor = null)}
  />

  <BreakRoom size={roomSize} {lounge} {registry} />

  <Whiteboard position={place.whiteboard} count={tally.total} />
  <TrophyShelf position={place.trophies} trophies={trophiesFor(tally.total)} />
{/if}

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
    {lounge}
    {cursor}
    {tint}
    {mini}
    ongone={(id) => {
      departed.add(id);
      departures++;
    }}
  />
{/each}

<style>
  .quiet {
    padding: 4px 12px;
    border-radius: 999px;
    background: #fffaf2;
    border: 2px solid #c9b49b;
    font: 600 12px system-ui, sans-serif;
    color: #8a7866;
    white-space: nowrap;
  }
</style>
