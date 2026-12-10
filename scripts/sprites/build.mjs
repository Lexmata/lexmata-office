// Turns Nano Banana sprite sheets into trimmed, transparent frames for the office.
//
//   node scripts/sprites/build.mjs [sheet-dir]
//
// Each sheet is `<sheet-dir>/<id>.png`: a 4x3 grid of poses (see FRAMES) on a
// flat chroma-green background. For every cast member in cast.json the script
// keys out the green, finds each figure, trims it, and writes
// `src/lib/sprites/cast/<id>/<frame>.webp` plus `src/lib/sprites/cast/manifest.json`.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const sheetDir = resolve(process.argv[2] ?? join(root, 'generated-images/sprites'));
const outDir = join(root, 'src/lib/sprites/cast');

/** Grid order of poses in every sheet, row by row. Keep in step with the prompt in cast.json. */
export const FRAMES = [
  'typing', 'leanBack', 'stretch', 'handRaised',
  'headDown', 'standing', 'cheer', 'walk',
  'backTyping', 'backWalk', 'backStanding', 'backLeanBack',
];
const COLS = 4;
const ROWS = 3;
/** Output frames are at most this tall; plenty for the office zoom range. */
const MAX_HEIGHT = 360;
const PAD = 4;

/** How "green screen" a pixel is: 0 not at all, 1 fully. */
function greenness(r, g, b) {
  const other = Math.max(r, b);
  if (g < 90) return 0;
  const lead = g - other;
  if (lead <= 25) return 0;
  if (lead >= 90) return 1;
  return (lead - 25) / 65;
}

async function keySheet(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const k = greenness(r, g, b);
    if (k > 0) {
      data[o + 3] = Math.round(255 * (1 - k));
      // Despill: pull the green fringe back to the other channels.
      data[o + 1] = Math.min(g, Math.max(r, b));
    }
  }
  return { data, width, height };
}

/** Connected components of opaque pixels (4-neighbour), as bounding boxes with sizes. */
function components({ data, width, height }) {
  const label = new Int32Array(width * height).fill(-1);
  const blobs = [];
  const stack = [];
  for (let start = 0; start < width * height; start++) {
    if (label[start] !== -1 || data[start * 4 + 3] < 128) continue;
    const blob = { minX: width, minY: height, maxX: 0, maxY: 0, size: 0, sx: 0, sy: 0 };
    label[start] = blobs.length;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % width;
      const y = (i - x) / width;
      blob.size++;
      blob.sx += x;
      blob.sy += y;
      if (x < blob.minX) blob.minX = x;
      if (x > blob.maxX) blob.maxX = x;
      if (y < blob.minY) blob.minY = y;
      if (y > blob.maxY) blob.maxY = y;
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= width * height) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === width - 1)) continue;
        if (label[j] !== -1 || data[j * 4 + 3] < 128) continue;
        label[j] = blobs.length;
        stack.push(j);
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

/** Groups blobs into grid cells by centroid and returns one box per cell. */
function cellBoxes(sheet) {
  const { width, height } = sheet;
  const cw = width / COLS;
  const ch = height / ROWS;
  const cells = Array.from({ length: COLS * ROWS }, () => []);
  for (const b of components(sheet)) {
    if (b.size < 40) continue; // specks
    const cx = b.sx / b.size;
    const cy = b.sy / b.size;
    const col = Math.min(COLS - 1, Math.floor(cx / cw));
    const row = Math.min(ROWS - 1, Math.floor(cy / ch));
    cells[row * COLS + col].push(b);
  }
  return cells.map((blobs, i) => {
    if (blobs.length === 0) throw new Error(`no figure found in cell ${i + 1} (${FRAMES[i]})`);
    const main = blobs.reduce((a, b) => (b.size > a.size ? b : a));
    // Keep the main figure plus anything small and close (sparkles, hair strands, sweat drops).
    const near = (b) =>
      b === main ||
      (b.minX < main.maxX + 60 && b.maxX > main.minX - 60 && b.minY < main.maxY + 60 && b.maxY > main.minY - 60);
    const keep = blobs.filter(near);
    return {
      left: Math.max(0, Math.min(...keep.map((b) => b.minX)) - PAD),
      top: Math.max(0, Math.min(...keep.map((b) => b.minY)) - PAD),
      right: Math.min(width - 1, Math.max(...keep.map((b) => b.maxX)) + PAD),
      bottom: Math.min(height - 1, Math.max(...keep.map((b) => b.maxY)) + PAD),
    };
  });
}

async function build() {
  const cast = JSON.parse(await readFile(join(here, 'cast.json'), 'utf8'));
  const manifestPath = join(outDir, 'manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : {};
  for (const member of cast.members) {
    const file = join(sheetDir, `${member.id}.png`);
    if (!existsSync(file)) {
      console.warn(`skip ${member.id}: no sheet at ${file}`);
      continue;
    }
    const sheet = await keySheet(file);
    const boxes = cellBoxes(sheet);
    const keyed = sharp(sheet.data, { raw: { width: sheet.width, height: sheet.height, channels: 4 } });
    const keyedPng = await keyed.png().toBuffer();
    // One scale per character, so every pose keeps the same proportions.
    const tallest = Math.max(...boxes.map((b) => b.bottom - b.top + 1));
    const scale = Math.min(1, MAX_HEIGHT / tallest);
    const frames = {};
    await mkdir(join(outDir, member.id), { recursive: true });
    for (const [i, box] of boxes.entries()) {
      const w = box.right - box.left + 1;
      const h = box.bottom - box.top + 1;
      const ow = Math.max(1, Math.round(w * scale));
      const oh = Math.max(1, Math.round(h * scale));
      await sharp(keyedPng)
        .extract({ left: box.left, top: box.top, width: w, height: h })
        .resize(ow, oh, { kernel: 'lanczos3' })
        .webp({ quality: 90, alphaQuality: 100 })
        .toFile(join(outDir, member.id, `${FRAMES[i]}.webp`));
      frames[FRAMES[i]] = { w: ow, h: oh };
    }
    manifest[member.id] = { kind: member.kind, name: member.name, gender: member.gender, frames };
    console.log(`${member.id}: ${Object.keys(frames).length} frames`);
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
}

await build();
