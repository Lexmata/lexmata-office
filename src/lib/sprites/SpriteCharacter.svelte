<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { Color, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
  import type { JointName } from '../anim/rig';
  import { SEATED_FRAMES, type FrameName } from './frames';
  import { frameTexture, type SpriteCast } from './cast';

  type Props = {
    cast: SpriteCast;
    frame: FrameName;
    flip?: boolean;
    /** Multiplied into the sprite colour, so it follows day and night. */
    tint?: string;
    /** World height of the standing frame. */
    height?: number;
    /** Filled with `root` (scaled for squash and stretch) and `head` (for bubbles and look-at). */
    joints?: Partial<Record<JointName, Group>>;
  };

  let { cast, frame, flip = false, tint = '#ffffff', height = 1.35, joints = $bindable() }: Props = $props();

  /** World units per pixel, from the standing frame, so every pose keeps its proportions. */
  const unit = $derived(height / cast.frames.standing.h);
  const current = $derived(cast.frames[frame]);
  const w = $derived(current.w * unit);
  const h = $derived(current.h * unit);
  /** Seated frames rest on the chair: lift them so the seat meets the cushion. */
  // The build measures whether each drawing actually sits; older manifests fall back to the pose list.
  const seated = $derived(cast.frames[frame]?.seated ?? SEATED_FRAMES.has(frame));
  const lift = $derived(seated ? 0.22 : 0);

  const geometry = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const material = new MeshBasicMaterial({ transparent: true, alphaTest: 0.35, side: DoubleSide, depthWrite: true });
  $effect(() => {
    material.map = frameTexture(current.url);
    material.needsUpdate = true;
  });
  $effect(() => {
    material.color = new Color(tint);
  });

  const root = new Group();
  const head = new Group();
  joints = { root, head };

  let billboard = $state<Group>();
  let mesh = $state<Mesh>();
  const { camera } = useThrelte();

  // Turn to face the camera around the vertical axis only, so sprites stand upright
  // on the floor. The camera looks down, which foreshortens a vertical plane: stretch to undo it.
  useTask(() => {
    if (!billboard || !mesh) return;
    const cam = camera.current;
    const parent = billboard.parent;
    if (!parent) return;
    parent.updateWorldMatrix(true, false);
    const pos = billboard.getWorldPosition(billboard.position.clone().set(0, 0, 0));
    const dx = cam.position.x - pos.x;
    const dz = cam.position.z - pos.z;
    const dy = cam.position.y - pos.y;
    const worldYaw = Math.atan2(dx, dz);
    // Undo any yaw the parents applied (the actor turns to walk).
    let parentYaw = 0;
    for (let o = parent; o; o = o.parent!) {
      parentYaw += o.rotation.y;
      if (!o.parent) break;
    }
    billboard.rotation.y = worldYaw - parentYaw;
    const elevation = Math.atan2(dy, Math.hypot(dx, dz));
    const stretch = 1 / Math.max(0.6, Math.cos(elevation));
    mesh.scale.set(w * (flip ? -1 : 1), h * stretch, 1);
    mesh.position.y = lift;
    head.position.set(0, lift + h * stretch * 0.62, 0);
  });
</script>

<T is={root}>
  <T.Group bind:ref={billboard}>
    <T.Mesh bind:ref={mesh} {geometry} {material} renderOrder={1} />
  </T.Group>
  <T is={head} />
  <!-- soft contact shadow -->
  {#if !seated}
    <T.Mesh rotation.x={-Math.PI / 2} position.y={0.012} scale={[w * 0.5, w * 0.32, 1]}>
      <T.CircleGeometry args={[1, 24]} />
      <T.MeshBasicMaterial color="#5b4a3c" transparent opacity={0.18} depthWrite={false} />
    </T.Mesh>
  {/if}
</T>
