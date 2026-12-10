<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { NoToneMapping, PCFShadowMap } from 'three';
  import GalleryScene from './GalleryScene.svelte';

  const KINDS = ['claude', 'kiro', 'codex'] as const;

  let base = $state('lexmata');

  const entries = $derived(
    Array.from({ length: 12 }, (_, i) => ({
      seed: `${base}/repo-${i}`,
      kind: KINDS[i % KINDS.length] as string,
    })),
  );

  function reroll() {
    base = Math.random().toString(36).slice(2, 8);
  }
</script>

<div class="gallery">
  <Canvas shadows={PCFShadowMap} toneMapping={NoToneMapping}>
    <GalleryScene {entries} />
  </Canvas>
  <header>
    <a href="#/">← Office</a>
    <span class="seed">seed: <code>{base}</code></span>
    <button type="button" onclick={reroll}>Re-roll</button>
  </header>
</div>

<style>
  .gallery {
    position: relative;
    width: 100%;
    height: 100%;
  }
  header {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgb(255 255 255 / 0.85);
    font: 14px system-ui, sans-serif;
    color: #4a3f36;
  }
  a {
    color: inherit;
  }
  button {
    font: inherit;
    padding: 4px 12px;
    border: none;
    border-radius: 6px;
    background: #e8834a;
    color: white;
    cursor: pointer;
  }
</style>
