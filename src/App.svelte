<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { NoToneMapping, PCFShadowMap } from 'three';
  import Gallery from './lib/gallery/Gallery.svelte';
  import CastGallery from './lib/sprites/CastGallery.svelte';
  import Scene from './lib/office/Scene.svelte';
  import Attention from './lib/ui/Attention.svelte';
  import Mini from './lib/ui/Mini.svelte';
  import MiniButton from './lib/ui/MiniButton.svelte';
  import Panel from './lib/ui/Panel.svelte';

  let route = $state(location.hash);
</script>

<svelte:window onhashchange={() => (route = location.hash)} />

{#if route === '#/gallery'}
  <Gallery />
{:else if route === '#/cast'}
  <CastGallery />
{:else if route === '#/mini'}
  <Mini />
{:else}
  <!-- Tone mapping would desaturate the pastel toon palette. -->
  <Canvas shadows={PCFShadowMap} toneMapping={NoToneMapping}>
    <Scene />
  </Canvas>
  <Panel />
  <Attention />
  <MiniButton />
{/if}
