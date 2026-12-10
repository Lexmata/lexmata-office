<script lang="ts">
  import { canControl, canPeek, focusWorker, promptWorker, readWorker } from '../state/actions';
  import { ui } from '../state/ui.svelte';
  import { workerStore } from '../state/workers.svelte';
  import { STATUS_COLOR } from '../office/status';
  import { settings } from '../state/settings.svelte';
  import CastPicker from './CastPicker.svelte';
  import Customiser from './Customiser.svelte';
  import { STATUS_LABEL, duration, whereLabel } from './format';

  const PEEK_LINES = 40;
  const PEEK_EVERY_MS = 2000;

  const worker = $derived(ui.selected ? workerStore.workers.get(ui.selected) : undefined);
  const controllable = $derived(worker ? canControl(worker) : false);
  const peekable = $derived(worker ? canPeek(worker) : false);
  const seed = $derived(ui.selected ? ui.seeds.get(ui.selected) : undefined);
  let customising = $state(false);

  let screen = $state('');
  let peekError = $state<string | null>(null);
  let message = $state('');
  let sending = $state(false);
  let notice = $state<{ text: string; error: boolean } | null>(null);
  let now = $state(Date.now());

  // Re-read the worker's terminal every couple of seconds while the panel is open.
  $effect(() => {
    const w = worker;
    if (!w || !peekable) {
      screen = '';
      return;
    }
    const id = w.id;
    let cancelled = false;
    const peek = () =>
      readWorker(workerStore.workers.get(id) ?? w, PEEK_LINES)
        .then((text) => {
          if (cancelled) return;
          screen = text.replace(/\s+$/, '');
          peekError = null;
        })
        .catch((err: unknown) => {
          if (!cancelled) peekError = String(err);
        });
    void peek();
    const timer = setInterval(peek, PEEK_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  });

  // Reset the composer when switching workers.
  $effect(() => {
    void ui.selected;
    message = '';
    notice = null;
  });

  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  async function send() {
    if (!worker || !message.trim() || sending) return;
    sending = true;
    notice = null;
    try {
      await promptWorker(worker, message);
      message = '';
      notice = { text: 'Sent.', error: false };
    } catch (err) {
      notice = { text: String(err), error: true };
    } finally {
      sending = false;
    }
  }

  async function focus() {
    if (!worker) return;
    try {
      await focusWorker(worker);
      notice = { text: 'Focused in herdr.', error: false };
    } catch (err) {
      notice = { text: String(err), error: true };
    }
  }

  // The worker vanished while the panel was open.
  $effect(() => {
    if (ui.selected && workerStore.mode !== 'connecting' && !workerStore.workers.has(ui.selected)) ui.selected = null;
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && ui.selected) ui.selected = null;
  }}
/>

{#if worker}
  <aside class="panel" aria-label="Worker details">
    <header>
      <div>
        <h2>{worker.repo?.name ?? worker.cwd ?? 'Worker'}</h2>
        <p class="kind"><span class="agent">{worker.kind}</span> · {whereLabel(worker)}</p>
      </div>
      <button class="close" aria-label="Close" onclick={() => (ui.selected = null)}>×</button>
    </header>

    <div class="status" style:--c={STATUS_COLOR[worker.status]}>
      <span class="dot"></span>
      {STATUS_LABEL[worker.status]}
      <span class="since">for {duration(now - worker.sinceMs)}</span>
    </div>

    <dl>
      {#if worker.title}<dt>Task</dt><dd>{worker.title}</dd>{/if}
      {#if worker.repo?.branch}<dt>Branch</dt><dd><code>{worker.repo.branch}</code></dd>{/if}
      {#if worker.repo?.worktree}<dt>Worktree</dt><dd><code>{worker.repo.worktree}</code></dd>{/if}
      {#if worker.cwd}<dt>Directory</dt><dd><code>{worker.cwd}</code></dd>{/if}
      <dt>Finished</dt><dd>{worker.completions} {worker.completions === 1 ? 'task' : 'tasks'}</dd>
    </dl>

    {#if peekable}
      <section class="peek">
        <h3>Their screen</h3>
        {#if peekError}
          <p class="error">{peekError}</p>
        {:else}
          <pre>{screen || 'Reading…'}</pre>
        {/if}
      </section>
    {/if}

    {#if controllable}

      <section class="tap" class:urgent={worker.status === 'needsInput'}>
        <h3>Tap on the shoulder</h3>
        <textarea
          bind:value={message}
          rows="3"
          placeholder={worker.status === 'needsInput' ? 'They are waiting on you…' : 'Send them a prompt'}
          onkeydown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send();
          }}
        ></textarea>
        <div class="actions">
          <button onclick={focus}>Focus in herdr</button>
          <button class="primary" disabled={!message.trim() || sending} onclick={send}>
            {sending ? 'Sending…' : 'Send'} <kbd>Ctrl+Enter</kbd>
          </button>
        </div>
        {#if notice}<p class:error={notice.error} class="notice">{notice.text}</p>{/if}
      </section>
    {:else}
      <p class="hint" data-source={worker.source}>
        {#if worker.office}
          This worker is in the office on {worker.office}, so you can watch it from here but not drive it.
        {:else}
          This worker comes from {worker.source === 'kiro' ? 'Kiro' : 'a Claude transcript'}, so the office can watch it but not control it.
        {/if}
      </p>
    {/if}

    {#if seed}
      <section class="custom">
        <button class="toggle" aria-expanded={customising} onclick={() => (customising = !customising)}>
          {customising ? '▾' : '▸'} Customise their look
        </button>
        {#if customising}
          {#if settings.style === 'sprites'}
            <CastPicker {seed} kind={worker.kind} />
          {:else}
            <Customiser {seed} kind={worker.kind} />
          {/if}
        {/if}
      </section>
    {/if}
  </aside>
{/if}

<style>
  .panel {
    position: fixed;
    top: 12px;
    right: 12px;
    bottom: 12px;
    width: min(420px, calc(100vw - 24px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    overflow: auto;
    background: #fffaf2;
    border: 2px solid #c9b49b;
    border-radius: 14px;
    box-shadow: 0 4px 0 #c9b49b, 0 12px 30px rgb(91 74 60 / 0.18);
    font: 14px/1.4 system-ui, sans-serif;
    color: #4a3c30;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  h3 {
    margin: 0 0 6px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #8a7866;
  }
  .kind {
    margin: 2px 0 0;
    color: #8a7866;
  }
  .agent {
    text-transform: capitalize;
  }
  .close {
    border: 0;
    background: none;
    font-size: 24px;
    line-height: 1;
    cursor: pointer;
    color: #8a7866;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 30%, transparent);
  }
  .since {
    font-weight: 400;
    color: #8a7866;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 4px 12px;
    margin: 0;
  }
  dt {
    color: #8a7866;
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  code {
    font-size: 12px;
  }
  pre {
    margin: 0;
    max-height: 320px;
    overflow: auto;
    padding: 10px;
    border-radius: 8px;
    background: #2e323a;
    color: #d7f2e9;
    font: 11px/1.35 ui-monospace, 'Cascadia Code', monospace;
    white-space: pre-wrap;
  }
  textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    padding: 8px;
    border-radius: 8px;
    border: 2px solid #d9c7b3;
    font: inherit;
    background: #fff;
  }
  .tap.urgent textarea {
    border-color: #f2994a;
    box-shadow: 0 0 0 3px rgb(242 153 74 / 0.25);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  button {
    padding: 6px 12px;
    border-radius: 8px;
    border: 2px solid #c9b49b;
    background: #fff;
    font: 600 13px system-ui, sans-serif;
    color: #5b4a3c;
    cursor: pointer;
  }
  button.primary {
    background: #f2994a;
    border-color: #d97a2b;
    color: #fff;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  kbd {
    font: 10px system-ui;
    opacity: 0.8;
  }
  .error {
    color: #c0392b;
  }
  .notice {
    margin: 6px 0 0;
    font-size: 12px;
  }
  .toggle {
    border: 0;
    background: none;
    padding: 0;
    font: 600 13px system-ui, sans-serif;
    color: #5b4a3c;
  }
  .hint {
    color: #8a7866;
  }
</style>
