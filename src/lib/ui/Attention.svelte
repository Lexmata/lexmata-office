<script lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
  import { AttentionTracker, notificationFor } from '../state/attention';
  import { workerStore } from '../state/workers.svelte';
  import { chime } from './chime';

  /** Watches for workers that start needing input: chimes, notifies, and updates the tray count. */
  const tracker = new AttentionTracker();
  let lastCount = -1;
  let allowed: Promise<boolean> | undefined;

  async function notify(title: string, body: string) {
    if (!isTauri()) return;
    allowed ??= isPermissionGranted().then((ok) => ok || requestPermission().then((p) => p === 'granted'));
    if (await allowed) sendNotification({ title, body });
  }

  $effect(() => {
    if (workerStore.mode === 'connecting') return;
    const { fresh, count } = tracker.update(workerStore.workers.values());
    if (fresh.length > 0) chime();
    for (const worker of fresh) {
      const { title, body } = notificationFor(worker);
      void notify(title, body).catch((err: unknown) => console.warn('[office] notification failed', err));
    }
    if (count !== lastCount) {
      lastCount = count;
      if (isTauri()) void invoke('set_attention', { count }).catch((err: unknown) => console.warn('[office] tray update failed', err));
    }
  });
</script>
