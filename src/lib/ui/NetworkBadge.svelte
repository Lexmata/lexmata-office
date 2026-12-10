<script lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';

  type PeerStatus = { name: string; address: string | null; online: boolean; workers: number };
  type LanStatus = { name: string; sharing: boolean; port: number; peers: PeerStatus[] };

  let status = $state<LanStatus | null>(null);
  let open = $state(false);
  let error = $state<string | null>(null);

  const online = $derived(status?.peers.filter((p) => p.online) ?? []);

  $effect(() => {
    if (!isTauri()) return;
    const refresh = () =>
      invoke<LanStatus>('lan_status').then(
        (s) => (status = s),
        (err: unknown) => (error = String(err)),
      );
    void refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  });

  async function toggleSharing() {
    if (!status) return;
    try {
      await invoke('set_lan_sharing', { on: !status.sharing });
      status = await invoke<LanStatus>('lan_status');
      error = null;
    } catch (err) {
      error = String(err);
    }
  }
</script>

{#if status}
  <div class="network">
    {#if open}
      <div class="card" role="dialog" aria-label="Offices on the network">
        <h3>Offices on the network</h3>
        {#if status.peers.length === 0}
          <p class="muted">None found yet. Other machines running Lexmata Office on this network show up here.</p>
        {:else}
          <ul>
            {#each status.peers as peer (peer.name)}
              <li class:offline={!peer.online}>
                <span class="dot"></span>
                <strong>{peer.name}</strong>
                <span class="muted">
                  {peer.online ? `${peer.workers} ${peer.workers === 1 ? 'agent' : 'agents'}` : 'not answering'}
                </span>
              </li>
            {/each}
          </ul>
        {/if}
        <label>
          <input type="checkbox" checked={status.sharing} onchange={toggleSharing} />
          Share this office's agents as <strong>{status.name}</strong>
        </label>
        <p class="muted small">
          Anyone on this network can then see these agents and read their screens. They can't type into them.
        </p>
        {#if error}<p class="error">{error}</p>{/if}
      </div>
    {/if}
    <button aria-expanded={open} title="Offices on the network" onclick={() => (open = !open)}>
      📡 {online.length === 0 ? 'No offices nearby' : `${online.length} ${online.length === 1 ? 'office' : 'offices'} nearby`}
      {#if !status.sharing}<span class="muted">· not sharing</span>{/if}
    </button>
  </div>
{/if}

<style>
  .network {
    position: relative;
    font: 13px system-ui, sans-serif;
    color: #5b4a3c;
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
  .card {
    position: absolute;
    left: 0;
    bottom: calc(100% + 8px);
    width: 280px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 2px solid #c9b49b;
    background: #fffaf2;
    box-shadow: 0 4px 0 #c9b49b;
  }
  h3 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  ul {
    list-style: none;
    margin: 0 0 10px;
    padding: 0;
  }
  li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 0;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4caf7a;
  }
  li.offline .dot {
    background: #c9b49b;
  }
  label {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .muted {
    color: #8a7866;
    font-weight: 400;
  }
  .small {
    font-size: 11px;
    margin: 6px 0 0;
  }
  .error {
    color: #c0392b;
    font-size: 12px;
  }
</style>
