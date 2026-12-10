<script lang="ts">
  import { T, useTask } from '@threlte/core';
  import type { Group } from 'three';
  import { damp } from '../anim/procedural';
  import { fixtures } from './fixtures';
  import { palette } from './palette';
  import { toon } from './toon';

  type Props = {
    size?: number;
    /** What the window shows; follows the time of day. */
    sky?: string;
    /** Someone is near the door: swing it open. */
    doorOpen?: boolean;
    /** Floor pointer events, for the cursor look-at. */
    onfloormove?: (point: { x: number; y: number; z: number }) => void;
    onfloorleave?: () => void;
  };

  let { size = 9, sky = palette.sky, doorOpen = false, onfloormove, onfloorleave }: Props = $props();

  const wallHeight = 3.2;
  const DOOR_W = 0.9;
  const DOOR_H = 2.05;
  const half = $derived(size / 2);
  const place = $derived(fixtures(size));
  const doorZ = $derived(place.door.position[1]);
  // The left wall in two pieces either side of the door, plus a lintel above it.
  const backPiece = $derived(doorZ - DOOR_W / 2 + half);
  const frontPiece = $derived(half - (doorZ + DOOR_W / 2));

  let hinge = $state<Group>();
  let swing = 0;
  useTask((dt) => {
    swing = damp(swing, doorOpen ? 1 : 0, 5, dt);
    if (hinge) hinge.rotation.y = swing * 1.4;
  });
</script>

<!-- floor -->
<T.Mesh
  rotation.x={-Math.PI / 2}
  receiveShadow
  material={toon(palette.floor)}
  onpointermove={(e: { point: { x: number; y: number; z: number } }) => onfloormove?.(e.point)}
  onpointerleave={() => onfloorleave?.()}
>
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
  <T.Mesh position={[1.5, 0.3, 0.135]}>
    <T.PlaneGeometry args={[2.4, 1.4]} />
    <T.MeshBasicMaterial color={sky} />
  </T.Mesh>
  <T.Mesh position={[1.5, 0.3, 0.14]} material={toon(palette.windowFrame)}>
    <T.BoxGeometry args={[0.06, 1.4, 0.02]} />
  </T.Mesh>
</T.Group>

<!-- left wall (-x), with the entrance door -->
<T.Mesh position={[-half, wallHeight / 2, -half + backPiece / 2]} receiveShadow material={toon(palette.wall)}>
  <T.BoxGeometry args={[0.2, wallHeight, backPiece]} />
</T.Mesh>
<T.Mesh position={[-half, wallHeight / 2, half - frontPiece / 2]} receiveShadow material={toon(palette.wall)}>
  <T.BoxGeometry args={[0.2, wallHeight, frontPiece]} />
</T.Mesh>
<T.Mesh position={[-half, (wallHeight + DOOR_H) / 2, doorZ]} receiveShadow material={toon(palette.wall)}>
  <T.BoxGeometry args={[0.2, wallHeight - DOOR_H, DOOR_W]} />
</T.Mesh>
<!-- dark hallway beyond the door, so the opening never shows the void -->
<T.Mesh position={[-half - 0.6, DOOR_H / 2, doorZ]} material={toon(palette.hallway)}>
  <T.BoxGeometry args={[0.1, DOOR_H + 0.2, DOOR_W + 0.6]} />
</T.Mesh>
<!-- frame -->
{#each [-1, 1] as s (s)}
  <T.Mesh position={[-half + 0.11, DOOR_H / 2, doorZ + s * (DOOR_W / 2 + 0.04)]} material={toon(palette.doorFrame)}>
    <T.BoxGeometry args={[0.06, DOOR_H, 0.08]} />
  </T.Mesh>
{/each}
<T.Mesh position={[-half + 0.11, DOOR_H + 0.04, doorZ]} material={toon(palette.doorFrame)}>
  <T.BoxGeometry args={[0.06, 0.08, DOOR_W + 0.16]} />
</T.Mesh>
<!-- the door swings into the room on a hinge at its back edge -->
<T.Group bind:ref={hinge} position={[-half + 0.04, 0, doorZ - DOOR_W / 2]}>
  <T.Mesh position={[0, DOOR_H / 2, DOOR_W / 2]} castShadow material={toon(palette.door)}>
    <T.BoxGeometry args={[0.05, DOOR_H - 0.02, DOOR_W - 0.02]} />
  </T.Mesh>
  <T.Mesh position={[0.05, DOOR_H * 0.48, DOOR_W - 0.14]} material={toon(palette.doorKnob)}>
    <T.SphereGeometry args={[0.035, 10, 8]} />
  </T.Mesh>
</T.Group>

<!-- skirting -->
<T.Mesh position={[0, 0.08, -half + 0.12]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[size, 0.16, 0.05]} />
</T.Mesh>
<T.Mesh position={[-half + 0.12, 0.08, -half + backPiece / 2]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[0.05, 0.16, backPiece]} />
</T.Mesh>
<T.Mesh position={[-half + 0.12, 0.08, half - frontPiece / 2]} material={toon(palette.wallTrim)}>
  <T.BoxGeometry args={[0.05, 0.16, frontPiece]} />
</T.Mesh>

<!-- plant in the corner -->
<T.Group position={[place.plant.position[0], 0, place.plant.position[1]]}>
  <T.Mesh position.y={0.25} castShadow material={toon(palette.plantPot)}>
    <T.CylinderGeometry args={[0.25, 0.2, 0.5, 16]} />
  </T.Mesh>
  <T.Mesh position.y={0.85} castShadow material={toon(palette.plant)}>
    <T.IcosahedronGeometry args={[0.45, 1]} />
  </T.Mesh>
</T.Group>

<!-- water cooler -->
<T.Group position={[place.cooler.position[0], 0, place.cooler.position[1]]}>
  <T.Mesh position.y={0.55} castShadow material={toon(palette.coolerBody)}>
    <T.BoxGeometry args={[0.45, 1.1, 0.45]} />
  </T.Mesh>
  <T.Mesh position.y={1.35} castShadow material={toon(palette.cooler)}>
    <T.CylinderGeometry args={[0.18, 0.18, 0.5, 16]} />
  </T.Mesh>
</T.Group>
