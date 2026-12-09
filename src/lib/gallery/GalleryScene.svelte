<script lang="ts">
  import { T, useThrelte } from '@threlte/core';
  import { HTML, OrbitControls } from '@threlte/extras';
  import Character from '../character/Character.svelte';
  import { dnaFor } from '../character/dna';
  import { EXPRESSION_NAMES } from '../character/expressions';
  import { toon } from '../office/toon';

  type Props = { entries: { seed: string; kind: string }[] };

  let { entries }: Props = $props();

  const COLS = 4;
  const DX = 1.25;
  const DY = 1.75;

  const { size } = useThrelte();
  const rows = $derived(Math.ceil(entries.length / COLS));
  // Fit the whole grid in the viewport.
  const zoom = $derived(Math.min($size.width / (COLS * DX + 0.6), $size.height / (rows * DY + 0.4)));

  const cells = $derived(
    entries.map((entry, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      return {
        ...entry,
        dna: dnaFor(entry.seed, entry.kind),
        expression: EXPRESSION_NAMES[i % EXPRESSION_NAMES.length]!,
        position: [(col - (COLS - 1) / 2) * DX, ((rows - 1) / 2 - row) * DY - 0.6, 0] as [number, number, number],
      };
    }),
  );
</script>

<T.OrthographicCamera makeDefault position={[0, 1.2, 10]} {zoom} near={-20} far={50}>
  <OrbitControls enableDamping enablePan={false} enableZoom={false} target={[0, 0, 0]} />
</T.OrthographicCamera>

<T.Color attach="background" args={['#f4ece1']} />
<T.AmbientLight intensity={1.1} color="#fff4e8" />
<T.HemisphereLight args={['#fff8ef', '#d9c7b3', 0.6]} />
<T.DirectionalLight position={[4, 6, 8]} intensity={2.2} castShadow shadow.mapSize={[2048, 2048]}
  shadow.camera.left={-6} shadow.camera.right={6} shadow.camera.top={6} shadow.camera.bottom={-6}
  shadow.bias={-0.0005}
/>

{#each cells as cell (cell.seed)}
  <T.Group position={cell.position}>
    <T.Mesh position.y={-0.03} receiveShadow material={toon('#e3d3bf')}>
      <T.CylinderGeometry args={[0.42, 0.45, 0.06, 32]} />
    </T.Mesh>
    <Character dna={cell.dna} expression={cell.expression} rotation={-0.25} />
    <HTML position.y={-0.16} center pointerEvents="none">
      <div class="label">
        <strong>{cell.kind}</strong> · {cell.dna.hair.style} · {cell.expression}
      </div>
    </HTML>
  </T.Group>
{/each}

<style>
  .label {
    white-space: nowrap;
    font: 11px system-ui, sans-serif;
    color: #6b5d50;
    background: rgb(255 255 255 / 0.75);
    padding: 1px 6px;
    border-radius: 6px;
  }
</style>
