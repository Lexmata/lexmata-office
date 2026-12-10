<script lang="ts">
  import { T } from '@threlte/core';
  import { HTML } from '@threlte/extras';
  import { OFFICE_SCALE, SEATED, SEAT_HEIGHT, SEAT_Z } from '../anim/poses';
  import Character from '../character/Character.svelte';
  import { dnaFor } from '../character/dna';
  import Desk from './Desk.svelte';
  import { DESKS, type Pod } from './layout';
  import { STATUS_COLOR, STATUS_EXPRESSION } from './status';
  import { toon } from './toon';

  type Props = { pod: Pod };

  let { pod }: Props = $props();

  const occupants = $derived(new Map(pod.seats.map((seat) => [seat.desk, seat])));
</script>

<T.Group position={pod.position}>
  {#each DESKS as desk, i (i)}
    {@const seat = occupants.get(i)}
    <Desk position={desk.position} rotation={desk.rotation}>
      {#if seat}
        <Character
          dna={dnaFor(seat.seed, seat.worker.kind)}
          expression={STATUS_EXPRESSION[seat.worker.status]}
          position={[0, SEAT_HEIGHT, SEAT_Z]}
          rotation={Math.PI}
          scale={OFFICE_SCALE}
          pose={SEATED}
        />
        <!-- status marker above the head -->
        <T.Mesh position={[0, 1.75, SEAT_Z]} material={toon(STATUS_COLOR[seat.worker.status])}>
          <T.OctahedronGeometry args={[0.07, 0]} />
        </T.Mesh>
      {/if}
    </Desk>
  {/each}

  <HTML position={[0, 2.4, 0]} center pointerEvents="none">
    <div class="sign">
      {pod.name}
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
</style>
