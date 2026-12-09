<script lang="ts">
  import { T } from '@threlte/core';
  import type { Snippet } from 'svelte';
  import type { Group } from 'three';
  import { JOINT_CHILDREN, jointOffset, jointRotation, type JointName, type Pose, type Vec3 } from './rig';

  type Props = {
    position?: Vec3;
    rotation?: number;
    scale?: number;
    pose?: Pose;
    /** Filled with every joint's group once created; M4 animates these directly. */
    joints?: Partial<Record<JointName, Group>>;
    /** Renders the meshes attached to one joint. */
    part: Snippet<[JointName]>;
  };

  let {
    position = [0, 0, 0],
    rotation = 0,
    scale = 1,
    pose,
    joints = $bindable(),
    part,
  }: Props = $props();

  const registry: Partial<Record<JointName, Group>> = {};
  joints = registry;
</script>

{#snippet joint(name: JointName)}
  <T.Group
    {name}
    position={jointOffset(name)}
    rotation={jointRotation(name, pose)}
    oncreate={(group) => {
      registry[name] = group;
    }}
  >
    {@render part(name)}
    {#each JOINT_CHILDREN[name] as child (child)}
      {@render joint(child)}
    {/each}
  </T.Group>
{/snippet}

<T.Group {position} rotation.y={rotation} scale={scale}>
  {@render joint('root')}
</T.Group>
