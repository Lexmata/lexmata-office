<script lang="ts">
  import { T } from '@threlte/core';
  import { HTML } from '@threlte/extras';
  import Desk from './Desk.svelte';
  import { DESKS, type Pod } from './layout';

  import { toon } from './toon';

  type Props = {
    pod: Pod;
    /** 0 by day, 1 at night: the pendant lamp over the pod. */
    lamps?: number;
  };

  let { pod, lamps = 0 }: Props = $props();

  // Workers are drawn by the scene's actors, so they can walk; the pod only lights up occupied screens.
  const occupants = $derived(new Map(pod.seats.map((seat) => [seat.desk, seat])));
</script>

<T.Group position={pod.position}>
  {#each DESKS as desk, i (i)}
    <Desk position={desk.position} rotation={desk.rotation} status={occupants.get(i)?.worker.status ?? null}
      papers={Math.min(8, occupants.get(i)?.worker.completions ?? 0)}
    />
  {/each}

  <!-- pendant lamp over the middle of the pod -->
  <T.Group position.y={3.05}>
    <T.Mesh position.y={0.2} material={toon('#5b6470')}>
      <T.CylinderGeometry args={[0.012, 0.012, 0.4, 6]} />
    </T.Mesh>
    <T.Mesh castShadow material={toon('#f2e6d0')}>
      <T.ConeGeometry args={[0.32, 0.26, 20, 1, true]} />
    </T.Mesh>
    <T.Mesh position.y={-0.1}>
      <T.SphereGeometry args={[0.09, 14, 10]} />
      <T.MeshBasicMaterial color={lamps > 0.05 ? '#fff2c4' : '#e8e2d6'} />
    </T.Mesh>
    {#if lamps > 0.05}
      <T.PointLight position.y={-0.4} color="#ffd9a0" intensity={lamps * 6} distance={6} decay={1.6} />
    {/if}
  </T.Group>

  <HTML position={[0, 2.4, 0]} center pointerEvents="none">
    <div class="sign">
      {pod.name}
      {#if pod.office}<small class="office" title="In the office on {pod.office}">📡 {pod.office}</small>{/if}
      {#if pod.host !== 'windows' && pod.host !== 'local'}<small>{pod.host.replace(/^wsl:/, '')}</small>{/if}
    </div>
  </HTML>
</T.Group>

<style>
  .sign {
    white-space: nowrap;
    padding: 3px 10px;
    border-radius: 8px;
    background: #fffaf2;
    border: 2px solid #c9b49b;
    font: 600 12px system-ui, sans-serif;
    color: #5b4a3c;
    box-shadow: 0 2px 0 #c9b49b;
  }
  small {
    margin-left: 6px;
    font-weight: 500;
    color: #8a7866;
  }
  small.office {
    padding: 1px 6px;
    border-radius: 6px;
    background: #e3f1fb;
    color: #2f6f9f;
  }
</style>
