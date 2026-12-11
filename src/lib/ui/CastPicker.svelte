<script lang="ts">
  import { kindClass } from '../sprites/kinds';
  import { appearance } from '../state/appearance.svelte';
  import { CAST } from '../sprites/cast';
  import { castFor } from '../sprites/frames';

  type Props = { seed: string; kind: string };

  let { seed, kind }: Props = $props();

  const chosen = $derived(appearance.sprite(seed, kind));
  const current = $derived(chosen ?? castFor(CAST, seed, kind)?.id);
  // Their own kind first, then everyone else.
  const ordered = $derived([...CAST].sort((a, b) => Number(b.kind === kindClass(kind)) - Number(a.kind === kindClass(kind))));
  let error = $state<string | null>(null);

  function pick(id: string | null) {
    appearance.saveSprite(seed, kind, id).then(
      () => (error = null),
      (err: unknown) => (error = String(err)),
    );
  }
</script>

<div class="cast">
  {#each ordered as member (member.id)}
    <button
      class="member"
      class:on={member.id === current}
      aria-pressed={member.id === current}
      title={`${member.name} (${member.kind})`}
      onclick={() => pick(member.id)}
    >
      <img src={member.frames.standing.url} alt={member.name} />
      <span>{member.name}</span>
    </button>
  {/each}
</div>
<div class="foot">
  {#if error}<span class="error">{error}</span>{/if}
  <button class="reset" disabled={!chosen} onclick={() => pick(null)}>Back to their usual look</button>
</div>

<style>
  .cast {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
    gap: 6px;
  }
  .member {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: 10px;
    border: 2px solid #e6d8c6;
    background: #fff;
    cursor: pointer;
    font: 600 11px system-ui, sans-serif;
    color: #5b4a3c;
  }
  .member.on {
    border-color: #f2994a;
    box-shadow: 0 0 0 2px rgb(242 153 74 / 0.3);
  }
  img {
    height: 72px;
    object-fit: contain;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 6px;
  }
  .reset {
    padding: 5px 10px;
    border-radius: 8px;
    border: 2px solid #c9b49b;
    background: #fff;
    font: 600 12px system-ui, sans-serif;
    color: #5b4a3c;
    cursor: pointer;
  }
  .reset:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .error {
    color: #c0392b;
    font-size: 12px;
  }
</style>
