<script lang="ts">
  import { T, useTask, useThrelte } from '@threlte/core';
  import { Color, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
  import type { JointName } from '../anim/rig';
  import { typingBeat } from '../anim/typing';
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
    /** Seeds the typing rhythm, so neighbours tap out of step. */
    seed?: number;
    /** Filled with `root` (scaled for squash and stretch) and `head` (for bubbles and look-at). */
    joints?: Partial<Record<JointName, Group>>;
  };

  let { cast, frame, flip = false, tint = '#ffffff', height = 1.35, seed = 0, joints = $bindable() }: Props = $props();

  /** World units per pixel, from the standing frame, so every pose keeps its proportions. */
  const unit = $derived(height / cast.frames.standing.h);
  const current = $derived(cast.frames[frame]);
  const w = $derived(current.w * unit);
  const h = $derived(current.h * unit);
  /** Seated frames rest on the chair: lift them so the seat meets the cushion. */
  // The build measures whether each drawing actually sits; older manifests fall back to the pose list.
  const seated = $derived(cast.frames[frame]?.seated ?? SEATED_FRAMES.has(frame));
  const lift = $derived(seated ? 0.22 : 0);

  // Subdivided so the typing frames can bend: hands tap, the head nods.
  const geometry = new PlaneGeometry(1, 1, 12, 48).translate(0, 0.5, 0);
  const rest = Float32Array.from(geometry.attributes.position!.array);
  let bent = false;

  /**
   * How each typing drawing bends, in sprite heights (0 feet, 1 top of the
   * head): `base` is where the bend starts (nothing below it moves, so the
   * keyboard stays put), `y` where it peaks, `spread` how far it reaches, `lift`
   * how high a stroke raises the hands, `nod` how far the head dips. The hands
   * rest on the keyboard, whose top edge each character records; from behind
   * only the shoulders show, so they move less.
   */
  const bendFor = (hands: number) => ({
    typing: { base: hands, y: hands + 0.06, spread: 0.06, lift: 0.024, nod: 0.012 },
    backTyping: { base: 0.38, y: 0.5, spread: 0.1, lift: 0.014, nod: 0.008 },
  });
  /** For a character without a measured keyboard height. */
  const DEFAULT_HANDS = 0.21;
  const HANDS = $derived(bendFor(cast.hands ?? DEFAULT_HANDS));

  const smooth = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return c * c * (3 - 2 * c);
  };

  /** Bends the sprite for this moment of typing, or puts it back when not typing. */
  function bend(now: number): void {
    const hands = frame === 'typing' || frame === 'backTyping' ? HANDS[frame] : null;
    const pos = geometry.attributes.position!;
    const arr = pos.array as Float32Array;
    if (!hands) {
      if (bent) {
        arr.set(rest);
        pos.needsUpdate = true;
        bent = false;
      }
      return;
    }
    const beat = typingBeat(now, seed);
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i]!;
      const y = rest[i + 1]!;
      // Each hand's half of the band lifts on its own stroke; the middle stays put.
      const band = smooth((y - hands.base) / 0.03) * Math.exp(-(((y - hands.y) / hands.spread) ** 2));
      const left = smooth((-x - 0.03) / 0.2);
      const right = smooth((x - 0.03) / 0.2);
      const lift = band * (beat.left * left + beat.right * right) * hands.lift;
      // The head dips a touch with each keystroke.
      const nod = -smooth((y - 0.55) / 0.35) * beat.nod * hands.nod;
      arr[i + 1] = y + lift + nod;
    }
    pos.needsUpdate = true;
    bent = true;
  }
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
    bend(performance.now() / 1000);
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
