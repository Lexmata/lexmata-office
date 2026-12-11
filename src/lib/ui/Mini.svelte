<script lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { Canvas } from '@threlte/core';
  import { NoToneMapping, PCFShadowMap } from 'three';
  import Scene from '../office/Scene.svelte';
  import { workerStore } from '../state/workers.svelte';

  // The mini window is transparent: drop the page background.
  $effect(() => {
    document.documentElement.classList.add('mini');
    return () => document.documentElement.classList.remove('mini');
  });

  const waiting = $derived([...workerStore.workers.values()].filter((w) => w.status === 'needsInput').length);

  function close() {
    if (isTauri()) void invoke('toggle_mini');
    else location.hash = '';
  }
</script>

<div class="mini">
  <!-- drag anywhere on the bar to move the frameless window -->
  <header data-tauri-drag-region>
    <span data-tauri-drag-region>Lexmata Office</span>
    {#if waiting > 0}<span class="badge" title="Workers needing input">{waiting}</span>{/if}
    <button aria-label="Close mini mode" onclick={close}>×</button>
  </header>
  <div class="stage">
    <Canvas shadows={PCFShadowMap} toneMapping={NoToneMapping}>
      <Scene mini />
    </Canvas>
  </div>
</div>

<style>
  :global(html.mini),
  :global(html.mini body),
  :global(html.mini #app) {
    background: transparent;
  }
  .mini {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 6px 6px 0;
    padding: 4px 6px 4px 12px;
    border-radius: 10px;
    background: rgb(255 250 242 / 0.92);
    border: 2px solid #c9b49b;
    font: 600 12px system-ui, sans-serif;
    color: #5b4a3c;
    cursor: grab;
    user-select: none;
  }
  header span:first-child {
    flex: 1;
  }
  .badge {
    min-width: 18px;
    padding: 1px 6px;
    border-radius: 999px;
    background: #f2994a;
    color: #fff;
    text-align: center;
  }
  button {
    border: 0;
    background: none;
    font-size: 18px;
    line-height: 1;
    color: #8a7866;
    cursor: pointer;
  }
  .stage {
    flex: 1;
    min-height: 0;
  }
</style>
