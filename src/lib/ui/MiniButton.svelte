<script lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';

  /** Opens the always-on-top mini office (or, in the browser, the mini route). */
  function open() {
    if (isTauri()) void invoke('toggle_mini').catch((err: unknown) => console.warn('[office] mini mode failed', err));
    else location.hash = '#/mini';
  }
</script>

<button class="mini" title="Mini mode: a small always-on-top office" onclick={open}>▣ Mini mode</button>

<style>
  .mini {
    position: fixed;
    left: 12px;
    bottom: 12px;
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
