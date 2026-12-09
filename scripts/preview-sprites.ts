/**
 * Sprite Preview — reassembles walk frames from the actual 3x3 key tiles so the art,
 * the snow and the seams can be judged before installing anything.
 *
 * For each set writes:
 *   <set>-contact.png  6x5 grid of all 30 frames, numbered
 *   <set>-loop.png     frames 27, 28, 29, 0, 1, 2 (loop seam)
 *   <set>.gif          10 fps animated loop (needs ffmpeg)
 * And, when Christmas key faces exist (default: <tiles>/../keys/christmas):
 *   key-faces-proof.png  each face at key size next to a 3x enlargement, to proofread the lettering
 *
 * Run: npm run preview:sprites -- --out <dir> [--tiles <dir>] [--sets a,b,c] [--faces <dir>]
 */

import { createCanvas, loadImage, Canvas } from 'canvas';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FRAME_COUNT = 30;
const TILE_SIZE = 120;
const GAP = 8; // dark gap between keys, like the device bezel
const FRAME_SIZE = TILE_SIZE * 3 + GAP * 4;
const BEZEL = '#16161a';
const FFMPEG_CANDIDATES = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const tilesDir = resolve(arg('--tiles') ?? join(import.meta.dirname, '..', 'assets', 'sprites', 'tiles'));
const outArg = arg('--out');
if (!outArg) {
  console.error('❌ --out <dir> is required');
  process.exit(1);
}
const outDir = resolve(outArg);
const sets = (arg('--sets') ?? 'ghost-walk-christmas,ghost-walk-worried-christmas,ghost-walk-fire-christmas')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const facesDir = resolve(arg('--faces') ?? join(tilesDir, '..', 'keys', 'christmas'));
const ZOOM = 3;

async function assembleFrame(setDir: string, frame: number): Promise<Canvas> {
  const canvas = createCanvas(FRAME_SIZE, FRAME_SIZE);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BEZEL;
  ctx.fillRect(0, 0, FRAME_SIZE, FRAME_SIZE);
  for (let tile = 0; tile < 9; tile++) {
    const file = join(setDir, `frame-${String(frame).padStart(2, '0')}-tile-${tile}.png`);
    if (!existsSync(file)) throw new Error(`missing tile ${file}`);
    const img = await loadImage(file);
    const col = tile % 3;
    const row = Math.floor(tile / 3);
    ctx.drawImage(img, GAP + col * (TILE_SIZE + GAP), GAP + row * (TILE_SIZE + GAP), TILE_SIZE, TILE_SIZE);
  }
  return canvas;
}

function sheet(frames: Canvas[], indices: number[], cols: number): Canvas {
  const label = 22;
  const rows = Math.ceil(indices.length / cols);
  const canvas = createCanvas(cols * FRAME_SIZE, rows * (FRAME_SIZE + label));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 16px Arial';
  ctx.textBaseline = 'middle';
  indices.forEach((frame, n) => {
    const x = (n % cols) * FRAME_SIZE;
    const y = Math.floor(n / cols) * (FRAME_SIZE + label);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`frame ${String(frame).padStart(2, '0')}`, x + 8, y + label / 2);
    ctx.drawImage(frames[frame], x, y + label);
  });
  return canvas;
}

/** Each face at its packaged size (what the key shows) beside a pixel-exact 3x enlargement. */
async function keyFacesProof(files: string[]): Promise<Canvas> {
  const images = await Promise.all(files.map((f) => loadImage(join(facesDir, f))));
  const size = Math.max(...images.map((i) => i.width));
  const pad = 16;
  const rowHeight = size * ZOOM + pad * 2 + 22;
  const canvas = createCanvas(pad * 3 + size + size * ZOOM, files.length * rowHeight);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BEZEL;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 16px Arial';
  ctx.textBaseline = 'middle';
  ctx.imageSmoothingEnabled = false;
  images.forEach((img, n) => {
    const y = n * rowHeight;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${files[n].replace(/\.png$/, '')} — ${img.width}x${img.height} as on the key | 3x enlargement`, pad, y + pad);
    ctx.drawImage(img, pad, y + pad + 22, img.width, img.height);
    ctx.drawImage(img, pad * 2 + size, y + pad + 22, img.width * ZOOM, img.height * ZOOM);
  });
  return canvas;
}

function findFfmpeg(): string | null {
  for (const candidate of FFMPEG_CANDIDATES) {
    try {
      execFileSync(candidate, ['-version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

(async () => {
  mkdirSync(outDir, { recursive: true });
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) console.warn('⚠️  ffmpeg not found — GIFs skipped');

  for (const set of sets) {
    const setDir = join(tilesDir, set);
    let frames: Canvas[];
    try {
      frames = [];
      for (let f = 0; f < FRAME_COUNT; f++) frames.push(await assembleFrame(setDir, f));
    } catch (error) {
      console.error(`❌ ${set}: ${(error as Error).message}`);
      process.exit(1);
    }

    const contact = join(outDir, `${set}-contact.png`);
    writeFileSync(contact, sheet(frames, [...Array(FRAME_COUNT).keys()], 6).toBuffer('image/png'));
    const loop = join(outDir, `${set}-loop.png`);
    writeFileSync(loop, sheet(frames, [27, 28, 29, 0, 1, 2], 6).toBuffer('image/png'));
    console.log(`🖼  ${set}: ${contact}, ${loop}`);

    if (ffmpeg) {
      const tmp = mkdtempSync(join(tmpdir(), 'kirocan-preview-'));
      try {
        frames.forEach((c, f) => writeFileSync(join(tmp, `frame-${String(f).padStart(2, '0')}.png`), c.toBuffer('image/png')));
        const gif = join(outDir, `${set}.gif`);
        execFileSync(ffmpeg, [
          '-y', '-loglevel', 'error', '-framerate', '10', '-i', join(tmp, 'frame-%02d.png'),
          '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', gif,
        ]);
        console.log(`🎞  ${set}: ${gif}`);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
  const faces = existsSync(facesDir) ? readdirSync(facesDir).filter((f) => f.endsWith('.png')).sort() : [];
  if (faces.length > 0) {
    const proof = join(outDir, 'key-faces-proof.png');
    writeFileSync(proof, (await keyFacesProof(faces)).toBuffer('image/png'));
    console.log(`🎄 ${faces.length} key face(s): ${proof}`);
  } else {
    console.log(`🎄 No Christmas key faces in ${facesDir}`);
  }
})();
