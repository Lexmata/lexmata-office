<script lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { settings } from '../state/settings.svelte';
  import { CAST } from '../sprites/cast';
  import NetworkBadge from './NetworkBadge.svelte';

  /** Opens the always-on-top mini office (or, in the browser, the mini route). */
  function open() {
    if (isTauri()) void invoke('toggle_mini').catch((err: unknown) => console.warn('[office] mini mode failed', err));
    else location.hash = '#/mini';
  }
</script>

<div class="bar">
  <button title="Mini mode: a small always-on-top office" onclick={open}>▣ Mini mode</button>
  {#if CAST.length > 0}
    <button
      title="Switch between the anime chibi sprites and the 3D figures"
      onclick={() => (settings.style = settings.style === 'sprites' ? '3d' : 'sprites')}
    >
      {settings.style === 'sprites' ? '✦ Chibi sprites' : '◆ 3D figures'}
    </button>
  {/if}
  <NetworkBadge />
</div>

<style>
  .bar {
    position: fixed;
    left: 12px;
    bottom: 12px;
    display: flex;
    gap: 8px;
  }
  button {
    padding: 6px 12px;
    border-radius: 10px;
    border: 2px solid #c9b49b;
    background: #fffaf2;
    box-shadow: 0 2px 0 #c9b49b;
    font: 600 12px system-ui, sans-serif;
    color: #5b4a3c;
    cursor: pointer;
  }
</style>
