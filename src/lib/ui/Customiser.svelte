<script lang="ts">
  import {
    ACCESSORIES,
    EYE_SHAPES,
    HAIR_STYLES,
    KIND_COLORS,
    LEG_STYLES,
    OUTER_STYLES,
    PALETTES,
    SHIRT_STYLES,
    compatible,
    type Accessory,
    type CharacterDna,
  } from '../character/dna';
  import { appearance } from '../state/appearance.svelte';

  type Props = { seed: string; kind: string };

  let { seed, kind }: Props = $props();

  const dna = $derived(appearance.dna(seed, kind));
  const custom = $derived(appearance.isCustom(seed, kind));
  let error = $state<string | null>(null);

  const LABEL: Record<string, string> = {
    catEarHood: 'cat-ear hood',
    collared: 'collared shirt',
    tee: 't-shirt',
    none: 'no layer',
  };
  const label = (v: string) => LABEL[v] ?? v;

  /** Applies a change to a copy of the current DNA and saves it; the office updates live. */
  function edit(change: (d: CharacterDna) => void) {
    const next = structuredClone($state.snapshot(dna)) as CharacterDna;
    change(next);
    appearance.save(seed, kind, next).then(
      () => (error = null),
      (err: unknown) => (error = String(err)),
    );
  }

  function toggle(a: Accessory) {
    edit((d) => {
      if (d.accessories.includes(a)) d.accessories = d.accessories.filter((x) => x !== a);
      else if (compatible(d.accessories, a)) d.accessories = [...d.accessories, a].slice(-2);
    });
  }

  // Claude and Kiro keep their signature colour; everyone else picks from the neutrals.
  const outerColors = $derived(dna.kind === 'other' ? PALETTES.outerNeutral : [KIND_COLORS[dna.kind]]);
</script>

{#snippet swatches(colors: readonly string[], current: string, pick: (c: string) => void)}
  <div class="swatches">
    {#each colors as c (c)}
      <button
        class="swatch"
        class:on={c === current}
        style:background={c}
        aria-label={c}
        aria-pressed={c === current}
        onclick={() => pick(c)}
      ></button>
    {/each}
  </div>
{/snippet}

{#snippet choice(options: readonly string[], current: string, pick: (v: string) => void)}
  <div class="choices">
    {#each options as o (o)}
      <button class="chip" class:on={o === current} aria-pressed={o === current} onclick={() => pick(o)}>{label(o)}</button>
    {/each}
  </div>
{/snippet}

<div class="customiser">
  <h4>Skin</h4>
  {@render swatches(PALETTES.skin, dna.skin, (c) => edit((d) => (d.skin = c)))}
  <label class="check"><input type="checkbox" checked={dna.freckles} onchange={() => edit((d) => (d.freckles = !d.freckles))} /> Freckles</label>

  <h4>Hair</h4>
  {@render choice(HAIR_STYLES, dna.hair.style, (v) => edit((d) => (d.hair.style = v as CharacterDna['hair']['style'])))}
  {@render swatches(PALETTES.hair, dna.hair.color, (c) => edit((d) => (d.hair.color = c)))}

  <h4>Eyes</h4>
  {@render choice(EYE_SHAPES, dna.eyes.shape, (v) => edit((d) => (d.eyes.shape = v as CharacterDna['eyes']['shape'])))}
  {@render swatches(PALETTES.iris, dna.eyes.iris, (c) => edit((d) => (d.eyes.iris = c)))}

  <h4>Shirt</h4>
  {@render choice(SHIRT_STYLES, dna.outfit.shirt.style, (v) => edit((d) => (d.outfit.shirt.style = v as CharacterDna['outfit']['shirt']['style'])))}
  {@render swatches(PALETTES.shirt, dna.outfit.shirt.color, (c) => edit((d) => (d.outfit.shirt.color = c)))}

  <h4>Outer layer</h4>
  {@render choice(
    dna.kind === 'other' ? OUTER_STYLES : OUTER_STYLES.filter((s) => s !== 'none'),
    dna.outfit.outer.style,
    (v) => edit((d) => (d.outfit.outer.style = v as CharacterDna['outfit']['outer']['style'])),
  )}
  {#if outerColors.length > 1}
    {@render swatches(outerColors, dna.outfit.outer.color, (c) => edit((d) => (d.outfit.outer.color = c)))}
  {/if}

  <h4>Legs and shoes</h4>
  {@render choice(LEG_STYLES, dna.outfit.legs.style, (v) => edit((d) => (d.outfit.legs.style = v as CharacterDna['outfit']['legs']['style'])))}
  {@render swatches(PALETTES.legs, dna.outfit.legs.color, (c) => edit((d) => (d.outfit.legs.color = c)))}
  {@render swatches(PALETTES.shoes, dna.outfit.shoes, (c) => edit((d) => (d.outfit.shoes = c)))}

  <h4>Accessories <small>(up to two)</small></h4>
  <div class="choices">
    {#each ACCESSORIES as a (a)}
      {@const on = dna.accessories.includes(a)}
      <button class="chip" class:on aria-pressed={on} disabled={!on && !compatible(dna.accessories, a)} onclick={() => toggle(a)}>
        {label(a)}
      </button>
    {/each}
  </div>

  <div class="foot">
    {#if error}<span class="error">{error}</span>{/if}
    <button class="reset" disabled={!custom} onclick={() => void appearance.save(seed, kind, null)}>Reset to generated look</button>
  </div>
</div>

<style>
  .customiser {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  h4 {
    margin: 6px 0 0;
    font-size: 12px;
    color: #8a7866;
  }
  small {
    font-weight: 400;
  }
  .swatches,
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .swatch {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 50%;
    border: 2px solid #d9c7b3;
    cursor: pointer;
  }
  .swatch.on {
    border-color: #5b4a3c;
    box-shadow: 0 0 0 2px #fffaf2, 0 0 0 4px #f2994a;
  }
  .chip {
    padding: 3px 9px;
    border-radius: 999px;
    border: 2px solid #d9c7b3;
    background: #fff;
    font: 600 12px system-ui, sans-serif;
    color: #5b4a3c;
    cursor: pointer;
    text-transform: capitalize;
  }
  .chip.on {
    background: #f2994a;
    border-color: #d97a2b;
    color: #fff;
  }
  .chip:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .check {
    font-size: 13px;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    align-items: center;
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
