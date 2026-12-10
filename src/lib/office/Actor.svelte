<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { untrack } from 'svelte';
  import { Group, Vector3 } from 'three';
  import { Animator, type Places } from '../anim/animator';
  import type { Effect } from '../anim/machine';
  import type { NavGrid } from '../anim/nav';
  import { OFFICE_SCALE, SEAT_Z } from '../anim/poses';
  import Character from '../character/Character.svelte';
  import { dnaFor } from '../character/dna';
  import type { ExpressionName } from '../character/expressions';
  import { fnv1a } from '../character/prng';
  import type { JointName } from '../character/rig';
  import type { Worker } from '../state/types';
  import type { ActorRegistry } from './actors';
  import Bubble from './effects/Bubble.svelte';
  import CodeBits from './effects/CodeBits.svelte';
  import Confetti from './effects/Confetti.svelte';
  import RainCloud from './effects/RainCloud.svelte';
  import Steam from './effects/Steam.svelte';
  import Zzz from './effects/Zzz.svelte';
  import { deskPoint, deskTransform, fixtures, standSpot } from './fixtures';
  import type { Pod } from './layout';

  type Props = {
    id: string;
    worker: Worker;
    pod: Pod;
    desk: number;
    seed: string;
    /** The worker has left the store; walk out, then call `ongone`. */
    removed: boolean;
    /** Present when the office opened: start in the chair. */
    seated: boolean;
    roomSize: number;
    nav: NavGrid;
    registry: ActorRegistry;
    /** The cursor on the floor, lifted to head height, or null. */
    cursor: Vector3 | null;
    ongone: (id: string) => void;
  };

  let { id, worker, pod, desk, seed, removed, seated, roomSize, nav, registry, cursor, ongone }: Props = $props();

  const dna = $derived(dnaFor(seed, worker.kind));

  function placesFor(pod: Pod, desk: number, size: number): Places {
    const f = fixtures(size);
    const half = size / 2;
    const { rotation } = deskTransform(pod, desk);
    const [mx, mz] = deskPoint(pod, desk, [0, -0.25]);
    const [cx, cz] = f.cooler.position;
    const [sx, sz] = f.cooler.spot;
    return {
      stand: standSpot(pod, desk),
      seat: deskPoint(pod, desk, [0, SEAT_Z]),
      seatYaw: rotation + Math.PI,
      monitor: [mx, 1.2, mz],
      cooler: f.cooler.spot,
      coolerYaw: Math.atan2(cx - sx, cz - sz),
      doorIn: f.door.spawn,
      doorOut: [-half - 0.8, f.door.position[1]],
    };
  }

  const places = $derived(placesFor(pod, desk, roomSize));
  const deskAt = $derived(deskTransform(pod, desk));

  const animator = untrack(() => new Animator(worker.status, fnv1a(id) % 1000, places, seated, performance.now() / 1000));

  let body = $state<Group>();
  let overhead = $state<Group>();
  let joints = $state<Partial<Record<JointName, Group>>>();
  let expression = $state<ExpressionName>(animator.expression);
  let effects = $state<Effect[]>([]);
  let confetti = $state(0);

  // New DNA means new meshes: forget the cached spring bones and eyes.
  $effect(() => {
    void dna;
    animator.rescan();
  });

  const { camera } = useThrelte();
  const head = new Vector3();
  const feet = new Vector3();
  let reported = false;

  useTask((dt) => {
    if (!body || !joints) return;
    const step = Math.min(dt, 0.1);
    const near = cursor && Math.hypot(cursor.x - body.position.x, cursor.z - body.position.z) < 1.8 ? cursor : null;
    animator.update(step, performance.now() / 1000, worker.status, removed, places, nav, body, joints, {
      cursor: near,
      neighbour: registry.neighbour(id, pod.key),
      camera: camera.current.position,
    });

    if (animator.expression !== expression) expression = animator.expression;
    const fx = animator.effects;
    if (fx.join() !== effects.join()) {
      if (fx.includes('confetti') && !effects.includes('confetti')) confetti++;
      effects = [...fx];
    }

    joints.head?.getWorldPosition(head);
    feet.copy(body.position);
    registry.update(id, pod.key, head, feet);
    // The head joint is at the neck; the top of the head is ~0.55 above it at office scale.
    if (overhead) overhead.position.set(head.x, Math.max(head.y, body.position.y + 1.0) + 0.85, head.z);

    if (animator.gone && !reported) {
      reported = true;
      registry.remove(id);
      ongone(id);
    }
  });

  $effect(() => () => registry.remove(id));
</script>

<T.Group bind:ref={body}>
  <Character {dna} {expression} scale={OFFICE_SCALE} bind:joints />
</T.Group>

<!-- Bubbles and clouds follow the head but don't turn with the body. -->
<T.Group bind:ref={overhead}>
  {#if effects.includes('alert')}
    <Bubble kind="alert" />
  {:else if effects.includes('check')}
    <Bubble kind="check" />
  {/if}
  {#if effects.includes('rain')}
    <RainCloud position={[0, 0.1, 0]} />
  {/if}
  {#if effects.includes('zzz')}
    <Zzz position={[0.25, 0, 0]} />
  {/if}
  {#key confetti}
    {#if confetti > 0}
      <Confetti />
    {/if}
  {/key}
</T.Group>

<!-- Things on the desk itself. -->
<T.Group position={deskAt.position} rotation.y={deskAt.rotation}>
  {#if effects.includes('typing')}
    <CodeBits position={[0, 1.3, -0.25]} />
  {/if}
  {#if effects.includes('steam')}
    <Steam position={[0.55, 0.93, 0.05]} />
  {/if}
</T.Group>
