<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { untrack } from 'svelte';
  import { Group, Vector3 } from 'three';
  import { Animator, type Places } from '../anim/animator';
  import { breakDue, type Effect } from '../anim/machine';
  import type { NavGrid } from '../anim/nav';
  import { SEAT_Z } from '../anim/poses';
  import { fnv1a } from '../anim/prng';
  import type { JointName } from '../anim/rig';
  import { HTML } from '@threlte/extras';
  import { focusWorker } from '../state/actions';
  import { appearance } from '../state/appearance.svelte';
  import { CAST, castById } from '../sprites/cast';
  import { castFor, frameFor, spriteView, type FrameName } from '../sprites/frames';
  import SpriteCharacter from '../sprites/SpriteCharacter.svelte';
  import type { Worker } from '../state/types';
  import { ui } from '../state/ui.svelte';
  import { STATUS_LABEL, duration } from '../ui/format';
  import { palette } from './palette';
  import { toon } from './toon';
  import type { ActorRegistry } from './actors';
  import Bubble from './effects/Bubble.svelte';
  import CodeBits from './effects/CodeBits.svelte';
  import KeyTaps from './effects/KeyTaps.svelte';
  import Confetti from './effects/Confetti.svelte';
  import RainCloud from './effects/RainCloud.svelte';
  import Steam from './effects/Steam.svelte';
  import Zzz from './effects/Zzz.svelte';
  import { breakRoom, deskPoint, deskTransform, fixtures, standSpot, type Venue } from './fixtures';
  import type { Lounge } from './lounge';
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
    /** Who is using what in the break room. */
    lounge: Lounge;
    /** The cursor on the floor, lifted to head height, or null. */
    cursor: Vector3 | null;
    /** Day/night tint: sprites ignore scene lights. */
    tint?: string;
    /** In the mini office there is no cooler or door: everyone stays at their desk. */
    mini?: boolean;
    ongone: (id: string) => void;
  };

  let { id, worker, pod, desk, seed, removed, seated, roomSize, nav, registry, lounge, cursor, tint = '#ffffff', mini = false, ongone }: Props = $props();

  // Their chosen chibi, else the one their seed and kind pick.
  const sprite = $derived(
    castById(appearance.sprite(seed, worker.kind) ?? '') ?? castById(castFor(CAST, seed, worker.kind)?.id ?? ''),
  );
  let frame = $state<FrameName>('standing');
  let flip = $state(false);
  $effect(() => {
    ui.seeds.set(id, seed);
  });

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

  const places = $derived.by(() => {
    const p = placesFor(pod, desk, roomSize);
    return mini ? { ...p, cooler: p.stand, coolerYaw: p.seatYaw, doorIn: p.stand, doorOut: p.stand } : p;
  });
  const deskAt = $derived(deskTransform(pod, desk));
  const lounging = $derived(breakRoom(roomSize).spots);

  /** The break-room venue held for this actor, if any; `using` once they are there. */
  let venue: Venue | null = null;
  let using = $state<Venue | null>(null);
  let paddle = $state<Group>();

  const animator = untrack(() => new Animator(worker.status, fnv1a(id) % 1000, places, seated, performance.now() / 1000));

  let body = $state<Group>();
  let overhead = $state<Group>();
  let joints = $state<Partial<Record<JointName, Group>>>();
  let effects = $state<Effect[]>([]);
  let confetti = $state(0);
  let ring = $state<Group>();

  const hovered = $derived(ui.hovered === id);
  const selected = $derived(ui.selected === id);

  // A new character means new meshes: forget the cached bones.
  $effect(() => {
    void sprite;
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
    const now = performance.now() / 1000;
    // Hold a spot in the break room from when a break is due until heading back.
    const m = animator.machine;
    if (!venue && !mini && !removed && breakDue(m, now)) venue = lounge.claim(id, animator.seed, m.breaks);
    else if (venue && m.mode !== 'break' && !breakDue(m, now)) {
      lounge.release(id);
      venue = null;
    }
    const here = venue ? { ...places, break: lounging[venue] } : places;
    animator.update(step, now, worker.status, removed, here, nav, body, joints, {
      cursor: near,
      neighbour: registry.neighbour(id, pod.key),
      camera: camera.current.position,
    });


    if (sprite) {
      const cam = camera.current.position;
      const view = spriteView(animator.yaw, Math.atan2(cam.x - body.position.x, cam.z - body.position.z));
      let next = frameFor(animator.pose, view.back);
      // A two-frame step: the stride frame on each footfall, standing in between.
      if (animator.pose === 'walk' && Math.sin(animator.stepPhase) ** 2 < 0.35) next = view.back ? 'backStanding' : 'standing';
      if (next !== frame) frame = next;
      if (view.flip !== flip) flip = view.flip;
      // A little waddle while walking.
      if (joints.root) joints.root.rotation.z = animator.pose === 'walk' ? Math.sin(animator.stepPhase) * 0.06 : 0;
    }
    const there = venue && animator.machine.mode === 'break' && animator.machine.arrived && !animator.walking ? venue : null;
    if (there !== using) using = there;
    if (paddle) paddle.rotation.y = Math.sin(now * 6.6 + animator.seed) * 0.6;

    const fx = animator.effects;
    if (fx.join() !== effects.join()) {
      if (fx.includes('confetti') && !effects.includes('confetti')) confetti++;
      effects = [...fx];
    }

    joints.head?.getWorldPosition(head);
    feet.copy(body.position);
    registry.update(id, pod.key, head, feet);
    // The head joint is at the neck; the top of the head is ~0.55 above it at office scale.
    if (ring) ring.position.set(body.position.x, 0.015, body.position.z);
    if (overhead) overhead.position.set(head.x, Math.max(head.y, body.position.y + 1.0) + 0.85, head.z);

    if (animator.gone && !reported) {
      reported = true;
      registry.remove(id);
      ongone(id);
    }
  });

  $effect(() => () => {
    registry.remove(id);
    lounge.release(id);
  });
</script>

<T.Group
  bind:ref={body}
  onpointerenter={(e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!removed) ui.hovered = id;
  }}
  onpointerleave={() => {
    if (ui.hovered === id) ui.hovered = null;
  }}
  onclick={(e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!removed) ui.selected = id;
  }}
  ondblclick={(e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!removed) void focusWorker(worker).catch((err: unknown) => console.warn('[office] focus failed', err));
  }}
>
  {#if sprite}
    {#key sprite.id}
      <SpriteCharacter cast={sprite} {frame} {flip} {tint} seed={animator.seed} bind:joints />
    {/key}
  {/if}
  <!-- What they picked up in the break room, held in front (local +z faces where they look). -->
  {#if using === 'pingpongL' || using === 'pingpongR'}
    <T.Group bind:ref={paddle} position={[0.16, 0.82, 0.3]}>
      <T.Mesh rotation.z={Math.PI / 2} position={[0, 0, 0]} castShadow material={toon('#d94f4f')}>
        <T.CylinderGeometry args={[0.08, 0.08, 0.015, 16]} />
      </T.Mesh>
      <T.Mesh position={[0, -0.1, 0]} material={toon('#c99a6e')}>
        <T.BoxGeometry args={[0.012, 0.09, 0.025]} />
      </T.Mesh>
    </T.Group>
  {:else if using === 'coffee'}
    <T.Group position={[0.12, 0.68, 0.22]}>
      <T.Mesh castShadow material={toon(palette.mug)}>
        <T.CylinderGeometry args={[0.045, 0.04, 0.09, 12]} />
      </T.Mesh>
      <Steam position={[0, 0.05, 0]} />
    </T.Group>
  {:else if using === 'fridge'}
    <T.Mesh position={[0.12, 0.68, 0.22]} castShadow material={toon('#f2994a')}>
      <T.BoxGeometry args={[0.06, 0.1, 0.045]} />
    </T.Mesh>
  {/if}
</T.Group>

{#if hovered || selected}
  <T.Group bind:ref={ring}>
    <T.Mesh rotation.x={-Math.PI / 2} material={toon(selected ? '#f2994a' : '#ffffff')}>
      <T.RingGeometry args={[0.42, 0.5, 40]} />
    </T.Mesh>
  </T.Group>
{/if}

<!-- Bubbles and clouds follow the head but don't turn with the body. -->
<T.Group bind:ref={overhead}>
  {#if hovered && !selected}
    <HTML position={[0, 0.35, 0]} center pointerEvents="none">
      <div class="tip">
        <strong>{worker.repo?.name ?? worker.kind}</strong>
        {#if worker.repo?.branch}<span class="branch">{worker.repo.branch}</span>{/if}
        <div>{STATUS_LABEL[worker.status]} · {duration(Date.now() - worker.sinceMs)}</div>
        {#if worker.office}<div class="office">📡 on {worker.office}</div>{/if}
        {#if worker.title}<div class="title">{worker.title}</div>{/if}
      </div>
    </HTML>
  {/if}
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
    <KeyTaps position={[0, 0.82, 0.1]} seed={animator.seed} />
  {/if}
  {#if effects.includes('steam')}
    <Steam position={[0.55, 0.93, 0.05]} />
  {/if}
</T.Group>

<style>
  .tip {
    min-width: 140px;
    max-width: 240px;
    padding: 6px 10px;
    border-radius: 10px;
    background: #fffaf2;
    border: 2px solid #c9b49b;
    box-shadow: 0 2px 0 #c9b49b;
    font: 12px/1.35 system-ui, sans-serif;
    color: #5b4a3c;
  }
  .branch {
    margin-left: 6px;
    font: 11px ui-monospace, monospace;
    color: #8a7866;
  }
  .title {
    color: #8a7866;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
