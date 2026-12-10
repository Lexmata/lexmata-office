<script lang="ts">
  import { T } from '@threlte/core';
  import { toon } from '../office/toon';
  import type { CharacterDna, EyeShape } from './dna';
  import type { Expression } from './expressions';
  import { BODY } from './rig';
  import { onSphere, shade } from './shapes';

  type Props = { dna: CharacterDna; expression: Expression };

  let { dna, expression }: Props = $props();

  const R = BODY.headRadius;
  const EYE_X = 0.092;
  const EYE_Y = -0.035;
  const EYE_R = 0.056;

  /** Width/height scale and resting eyelid for each eye shape. */
  const SHAPES: Record<EyeShape, { sx: number; sy: number; lid: number }> = {
    round: { sx: 1, sy: 1.12, lid: 0 },
    almond: { sx: 1.15, sy: 0.85, lid: 0.15 },
    sleepy: { sx: 1.08, sy: 1, lid: 0.35 },
  };

  const shape = $derived(SHAPES[dna.eyes.shape]);
  const lid = $derived(Math.min(Math.max(expression.lid, shape.lid), 1));
  const browColor = $derived(shade(dna.hair.color, 0.75));
  const ink = '#5a3434';
  const blushScale = $derived(0.6 + 0.4 * expression.blush);
  const FRECKLES: [number, number][] = [
    [-0.018, 0.016],
    [0.004, 0.024],
    [0.02, 0.012],
  ];
</script>

{#snippet eye(s: number)}
  {@const at = onSphere(R, EYE_X * s, EYE_Y, -0.012)}
  <T.Group position={at.position} rotation={at.rotation}>
    <!-- the animator squashes this group to blink -->
    <T.Group name="blink">
      <T.Group scale={[shape.sx, shape.sy, 1]}>
        <T.Mesh scale.z={0.45} material={toon('#ffffff')}>
          <T.SphereGeometry args={[EYE_R, 20, 14]} />
        </T.Mesh>
        <T.Mesh position.z={0.012} scale.z={0.35} material={toon(dna.eyes.iris)}>
          <T.SphereGeometry args={[0.04, 18, 12]} />
        </T.Mesh>
        <T.Mesh position.z={0.019} scale.z={0.3} material={toon('#1f1a24')}>
          <T.SphereGeometry args={[0.021 * expression.pupil, 14, 10]} />
        </T.Mesh>
        <T.Mesh position={[0.016 * s, 0.02, 0.027]} material={toon('#ffffff')}>
          <T.SphereGeometry args={[0.012, 10, 8]} />
        </T.Mesh>
        <T.Mesh position={[-0.012 * s, -0.016, 0.027]} material={toon('#ffffff')}>
          <T.SphereGeometry args={[0.0065, 8, 6]} />
        </T.Mesh>
        {#if lid > 0.02}
          <!-- upper lid: a dome over the top of the eye that grows downward -->
          <T.Mesh scale.z={0.5} material={toon(dna.skin)}>
            <T.SphereGeometry args={[EYE_R * 1.05, 20, 10, 0, Math.PI * 2, 0, lid * Math.PI]} />
          </T.Mesh>
        {/if}
      </T.Group>
    </T.Group>
  </T.Group>
{/snippet}

{#snippet brow(s: number)}
  {@const at = onSphere(R, 0.088 * s, 0.05 + expression.browLift, 0.002)}
  <T.Group position={at.position} rotation={at.rotation}>
    <T.Mesh rotation.z={Math.PI / 2 - expression.browTilt * s} material={toon(browColor)}>
      <T.CapsuleGeometry args={[0.009, 0.045, 3, 8]} />
    </T.Mesh>
  </T.Group>
{/snippet}

{#snippet mouth()}
  {@const at = onSphere(R, 0, -0.118, 0.001)}
  <T.Group position={at.position} rotation={at.rotation}>
    {#if expression.mouth === 'smile'}
      <T.Mesh rotation.z={Math.PI} position.y={0.012} material={toon(ink)}>
        <T.TorusGeometry args={[0.028, 0.006, 6, 16, Math.PI]} />
      </T.Mesh>
    {:else if expression.mouth === 'frown'}
      <T.Mesh position.y={-0.016} material={toon(ink)}>
        <T.TorusGeometry args={[0.024, 0.006, 6, 16, Math.PI]} />
      </T.Mesh>
    {:else if expression.mouth === 'flat'}
      <T.Mesh rotation.z={Math.PI / 2} material={toon(ink)}>
        <T.CapsuleGeometry args={[0.006, 0.03, 3, 6]} />
      </T.Mesh>
    {:else if expression.mouth === 'open'}
      <T.Mesh scale={[1, 1.25, 0.35]} material={toon('#7a3a42')}>
        <T.SphereGeometry args={[0.024, 14, 10]} />
      </T.Mesh>
    {:else if expression.mouth === 'cat'}
      {#each [-1, 1] as s (s)}
        <T.Mesh position={[0.0155 * s, 0.006, 0]} rotation.z={Math.PI} material={toon(ink)}>
          <T.TorusGeometry args={[0.0155, 0.005, 6, 12, Math.PI]} />
        </T.Mesh>
      {/each}
    {/if}
  </T.Group>
{/snippet}

{#snippet cheek(s: number)}
  {@const at = onSphere(R, 0.15 * s, -0.095, -0.004)}
  <T.Group position={at.position} rotation={at.rotation}>
    {#if expression.blush > 0.05}
      <T.Mesh scale={[1.4 * blushScale, 0.75 * blushScale, 0.2]} material={toon('#f5a3a3')}>
        <T.SphereGeometry args={[0.03, 14, 8]} />
      </T.Mesh>
    {/if}
    {#if dna.freckles}
      {#each FRECKLES as [fx, fy] (fx)}
        <T.Mesh position={[fx * s, fy, 0.004]} material={toon(shade(dna.skin, 0.72))}>
          <T.SphereGeometry args={[0.0045, 6, 4]} />
        </T.Mesh>
      {/each}
    {/if}
  </T.Group>
{/snippet}

<!-- Face details are too small for outlines; they read better without. -->
<T.Group userData={{ noOutline: true }}>
  {@render eye(1)}
  {@render eye(-1)}
  {@render brow(1)}
  {@render brow(-1)}
  {@render mouth()}
  {@render cheek(1)}
  {@render cheek(-1)}
</T.Group>
