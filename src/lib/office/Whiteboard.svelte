<script lang="ts">
  import { T } from '@threlte/core';
  import { CanvasTexture, SRGBColorSpace } from 'three';
  import { toon } from './toon';

  type Props = { position?: [number, number, number]; count: number };

  let { position = [0, 0, 0], count }: Props = $props();

  const W = 512;
  const H = 300;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;

  function draw(n: number) {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.fillStyle = '#fbfbf7';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#5b6fa8';
    g.font = '600 34px "Comic Sans MS", "Segoe Print", system-ui, sans-serif';
    g.fillText('Done today', 28, 54);
    g.fillStyle = '#e0684b';
    g.font = '700 110px "Comic Sans MS", "Segoe Print", system-ui, sans-serif';
    g.fillText(String(n), 28, 170);
    // Tally marks in groups of five, up to what fits.
    g.strokeStyle = '#3d7d6c';
    g.lineWidth = 6;
    g.lineCap = 'round';
    const shown = Math.min(n, 40);
    for (let i = 0; i < shown; i++) {
      const group = Math.floor(i / 5);
      const inGroup = i % 5;
      const gx = 28 + (group % 8) * 58;
      const gy = 200;
      g.beginPath();
      if (inGroup < 4) {
        const x = gx + inGroup * 11;
        g.moveTo(x, gy);
        g.lineTo(x + 2, gy + 60);
      } else {
        g.moveTo(gx - 6, gy + 48);
        g.lineTo(gx + 44, gy + 12);
      }
      g.stroke();
    }
    if (n > 40) {
      g.fillStyle = '#3d7d6c';
      g.font = '600 28px system-ui, sans-serif';
      g.fillText('+', W - 50, 250);
    }
    texture.needsUpdate = true;
  }

  $effect(() => draw(count));
</script>

<T.Group {position}>
  <!-- frame and tray -->
  <T.Mesh castShadow material={toon('#c9ccd4')}>
    <T.BoxGeometry args={[2.1, 1.28, 0.06]} />
  </T.Mesh>
  <T.Mesh position.z={0.032}>
    <T.PlaneGeometry args={[2.0, 1.18]} />
    <T.MeshBasicMaterial map={texture} />
  </T.Mesh>
  <T.Mesh position={[0, -0.66, 0.08]} material={toon('#b3b7c2')}>
    <T.BoxGeometry args={[1.2, 0.04, 0.12]} />
  </T.Mesh>
  {#each ['#e0684b', '#5b6fa8', '#3d7d6c'] as color, i (color)}
    <T.Mesh position={[-0.35 + i * 0.12, -0.62, 0.1]} rotation.z={Math.PI / 2} material={toon(color)}>
      <T.CylinderGeometry args={[0.018, 0.018, 0.1, 8]} />
    </T.Mesh>
  {/each}
</T.Group>
