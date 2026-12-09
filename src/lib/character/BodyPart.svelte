<script lang="ts">
  import { T } from '@threlte/core';
  import { DoubleSide, Vector2 } from 'three';
  import { toon } from '../office/toon';
  import type { CharacterDna } from './dna';
  import { SPRING_PREFIX, sideSign, splitJoint, type JointName, type Vec3 } from './rig';
  import { TORSO_DEPTH, shade, span, torsoFront, torsoProfile } from './shapes';

  type Props = { joint: JointName; dna: CharacterDna };

  let { joint, dna }: Props = $props();

  const { base, side } = $derived(splitJoint(joint));
  const sign = $derived(side ? sideSign(side) : 1);

  const outfit = $derived(dna.outfit);
  const outer = $derived(outfit.outer.style);
  const sleeved = $derived(outer === 'hoodie' || outer === 'cardigan');
  const upperArmColor = $derived(sleeved ? outfit.outer.color : outfit.shirt.color);
  const forearmColor = $derived(
    sleeved ? outfit.outer.color : outfit.shirt.style === 'collared' ? outfit.shirt.color : dna.skin,
  );
  const legColor = $derived(outfit.legs.style === 'trousers' ? outfit.legs.color : dna.skin);

  const OUTER_GROW = 1.07;
  const outerGap = $derived(outer === 'vest' ? 0.55 : outer === 'cardigan' ? 0.32 : 0);
  const frontZ = $derived(torsoFront(outer === 'none' ? 1 : OUTER_GROW) + 0.006);

  // Lanyard straps run from either side of the neck to the badge.
  const badge: Vec3 = $derived([0, 0.0, frontZ + 0.004]);
  const straps = $derived(
    [1, -1].map((s) => span([0.06 * s, 0.15, frontZ - 0.035], [0.012 * s, badge[1] + 0.04, badge[2]])),
  );

  const skirt = [
    new Vector2(0.132, 0.03),
    new Vector2(0.15, -0.02),
    new Vector2(0.205, -0.14),
    new Vector2(0.212, -0.155),
  ];
  const ghostSkirt = [new Vector2(0.03, 0), new Vector2(0.032, -0.03), new Vector2(0.036, -0.04)];
</script>

{#if base === 'hips'}
  <!-- pelvis -->
  <T.Mesh position.y={-0.01} scale={[1.02, 0.62, 0.85]} castShadow material={toon(outfit.legs.color)}>
    <T.SphereGeometry args={[0.14, 24, 12]} />
  </T.Mesh>
  {#if outfit.legs.style === 'skirt'}
    <T.Mesh scale.z={0.9} castShadow material={toon(outfit.legs.color, DoubleSide)}>
      <T.LatheGeometry args={[skirt, 24]} />
    </T.Mesh>
  {/if}
  {#if dna.keychain}
    <T.Group name={`${SPRING_PREFIX}keychain`} position={[0.13, -0.01, 0.07]}>
      <T.Mesh rotation.y={Math.PI / 2} material={toon('#c9c9d1')}>
        <T.TorusGeometry args={[0.014, 0.004, 6, 12]} />
      </T.Mesh>
      <T.Group position.y={-0.06}>
        <T.Mesh castShadow material={toon('#f7f5ff')}>
          <T.SphereGeometry args={[0.03, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </T.Mesh>
        <T.Mesh castShadow material={toon('#f7f5ff', DoubleSide)}>
          <T.LatheGeometry args={[ghostSkirt, 16]} />
        </T.Mesh>
        {#each [-1, 1] as s (s)}
          <T.Mesh position={[0.011 * s, 0.008, 0.027]} material={toon('#2b2340')}>
            <T.SphereGeometry args={[0.0055, 8, 6]} />
          </T.Mesh>
        {/each}
      </T.Group>
    </T.Group>
  {/if}
{:else if base === 'chest'}
  <!-- torso: the shirt is the body -->
  <T.Mesh scale.z={TORSO_DEPTH} castShadow material={toon(outfit.shirt.color)}>
    <T.LatheGeometry args={[torsoProfile(), 24]} />
  </T.Mesh>
  {#if outfit.shirt.style === 'collared'}
    {#each [-1, 1] as s (s)}
      <T.Mesh
        position={[0.036 * s, 0.152, 0.065]}
        rotation={[0.9, 0, 0.6 * s]}
        scale={[1, 1, 0.3]}
        material={toon(shade(outfit.shirt.color, 0.94))}
      >
        <T.ConeGeometry args={[0.035, 0.07, 3]} />
      </T.Mesh>
    {/each}
  {/if}

  {#if outer !== 'none'}
    <T.Mesh
      scale={[1, 0.99, TORSO_DEPTH]}
      castShadow
      material={toon(outfit.outer.color, outerGap > 0 ? DoubleSide : undefined)}
    >
      <T.LatheGeometry args={[torsoProfile(OUTER_GROW), 24, outerGap, Math.PI * 2 - 2 * outerGap]} />
    </T.Mesh>
  {/if}
  {#if outer === 'hoodie'}
    <!-- hood bunched behind the neck, front pocket and drawstrings -->
    <T.Mesh position={[0, 0.15, -0.075]} rotation.x={1.15} castShadow material={toon(outfit.outer.color)}>
      <T.TorusGeometry args={[0.075, 0.042, 10, 20]} />
    </T.Mesh>
    <T.Mesh position={[0, -0.085, frontZ - 0.008]} material={toon(shade(outfit.outer.color, 0.93))}>
      <T.BoxGeometry args={[0.17, 0.07, 0.02]} />
    </T.Mesh>
    <T.Group name={`${SPRING_PREFIX}strings`} position={[0, 0.12, frontZ - 0.01]}>
      {#each [-1, 1] as s (s)}
        <T.Mesh position={[0.028 * s, -0.04, 0]} material={toon('#f4f0ea')}>
          <T.CapsuleGeometry args={[0.006, 0.07, 3, 6]} />
        </T.Mesh>
      {/each}
    </T.Group>
  {/if}

  <!-- lanyard with a badge -->
  <T.Group name={`${SPRING_PREFIX}lanyard`}>
    {#each straps as strap, i (i)}
      <T.Mesh position={strap.position} rotation={strap.rotation} material={toon(dna.accent)}>
        <T.CapsuleGeometry args={[0.006, strap.length, 2, 6]} />
      </T.Mesh>
    {/each}
    <T.Mesh position={badge} castShadow material={toon('#ffffff')}>
      <T.BoxGeometry args={[0.065, 0.085, 0.008]} />
    </T.Mesh>
    <T.Mesh position={[badge[0], badge[1] + 0.028, badge[2] + 0.005]} material={toon(dna.accent)}>
      <T.BoxGeometry args={[0.065, 0.02, 0.003]} />
    </T.Mesh>
  </T.Group>
{:else if base === 'neck'}
  <T.Mesh position.y={0.03} material={toon(dna.skin)}>
    <T.CapsuleGeometry args={[0.045, 0.05, 4, 12]} />
  </T.Mesh>
{:else if base === 'shoulder'}
  <T.Mesh castShadow material={toon(upperArmColor)}>
    <T.SphereGeometry args={[0.056, 16, 10]} />
  </T.Mesh>
{:else if base === 'upperArm'}
  <T.Mesh position.y={-0.065} castShadow material={toon(upperArmColor)}>
    <T.CapsuleGeometry args={[0.05, 0.07, 4, 12]} />
  </T.Mesh>
{:else if base === 'forearm'}
  <T.Mesh position.y={-0.06} castShadow material={toon(forearmColor)}>
    <T.CapsuleGeometry args={[0.044, 0.07, 4, 12]} />
  </T.Mesh>
{:else if base === 'hand'}
  <!-- mitten with a separate thumb, so hands can grip mugs and press keys -->
  <T.Mesh position.y={-0.035} scale={[0.8, 1.05, 0.68]} castShadow material={toon(dna.skin)}>
    <T.SphereGeometry args={[0.048, 16, 12]} />
  </T.Mesh>
  <T.Mesh position={[-0.006 * sign, -0.018, 0.03]} rotation.x={0.6} material={toon(dna.skin)}>
    <T.CapsuleGeometry args={[0.015, 0.024, 3, 8]} />
  </T.Mesh>
{:else if base === 'thigh'}
  <T.Mesh position.y={-0.095} castShadow material={toon(legColor)}>
    <T.CapsuleGeometry args={[0.062, 0.12, 4, 12]} />
  </T.Mesh>
{:else if base === 'shin'}
  <T.Mesh position.y={-0.09} castShadow material={toon(legColor)}>
    <T.CapsuleGeometry args={[0.052, 0.11, 4, 12]} />
  </T.Mesh>
{:else if base === 'foot'}
  <T.Mesh position={[0, 0, 0.03]} scale={[0.8, 0.55, 1.2]} castShadow material={toon(outfit.shoes)}>
    <T.SphereGeometry args={[0.07, 16, 10]} />
  </T.Mesh>
{/if}
