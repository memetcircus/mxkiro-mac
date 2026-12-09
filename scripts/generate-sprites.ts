/**
 * Sprite Generator — Creates all PNG assets for MX Creative Console LCD buttons.
 * 
 * Generates:
 * - Ghost walk animation frames (30 frames)
 * - Ghost face expression variants
 * - Fire/burning animation frames
 * - Button background templates
 * - Christmas Edition walk sets (Santa hat art + code-drawn snow)
 * - Christmas Edition key-face backgrounds (one per LCD page)
 * 
 * Run: npx tsx scripts/generate-sprites.ts [--christmas-only] [--christmas-placeholder]
 */

import { createCanvas, loadImage, Canvas, CanvasRenderingContext2D, Image } from 'canvas';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const CANVAS_SIZE = 360; // 3x3 grid, each tile 120px
const TILE_SIZE = 120;
const FRAME_COUNT = 30;
const REPO_DIR = join(import.meta.dirname, '..');
const ASSETS_DIR = join(REPO_DIR, 'assets');
const OUTPUT_DIR = join(ASSETS_DIR, 'sprites');

// Ensure output directories exist
mkdirSync(join(OUTPUT_DIR, 'ghost-walk'), { recursive: true });
mkdirSync(join(OUTPUT_DIR, 'ghost-faces'), { recursive: true });
mkdirSync(join(OUTPUT_DIR, 'fire'), { recursive: true });
mkdirSync(join(OUTPUT_DIR, 'tiles', 'ghost-walk'), { recursive: true });
mkdirSync(join(OUTPUT_DIR, 'tiles', 'fire'), { recursive: true });

// --- Color Palette ---
const COLORS = {
  purple: '#7C3AED',
  purpleDark: '#5B21B6',
  purpleLight: '#A78BFA',
  white: '#FFFFFF',
  black: '#000000',
  ghostShadow: 'rgba(0, 0, 0, 0.1)',
  fireOrange: '#F97316',
  fireRed: '#DC2626',
  fireYellow: '#FDE047',
};


// --- Ghost Drawing ---

function drawGhost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  expression: 'normal' | 'happy' | 'thinking' | 'surprised' | 'angry' | 'sleepy' = 'normal'
): void {
  const w = size;
  const h = size * 1.1;
  const centerX = x + w / 2;
  const topY = y + size * 0.05;

  // Ghost body
  ctx.fillStyle = COLORS.white;
  ctx.beginPath();

  // Head (rounded top)
  ctx.arc(centerX, topY + w * 0.4, w * 0.4, Math.PI, 0, false);

  // Right side
  ctx.lineTo(centerX + w * 0.4, topY + h * 0.75);

  // Wavy bottom
  const waveCount = 3;
  const waveWidth = (w * 0.8) / waveCount;
  for (let i = 0; i < waveCount; i++) {
    const waveX = centerX + w * 0.4 - i * waveWidth;
    const nextX = waveX - waveWidth;
    const midX = (waveX + nextX) / 2;
    const curveY = i % 2 === 0 ? topY + h * 0.85 : topY + h * 0.72;
    ctx.quadraticCurveTo(midX, curveY, nextX, topY + h * 0.75);
  }

  // Left side
  ctx.lineTo(centerX - w * 0.4, topY + w * 0.4);

  ctx.closePath();
  ctx.fill();

  // Eyes based on expression
  const eyeY = topY + w * 0.38;
  const eyeSpacing = w * 0.12;
  const eyeSize = w * 0.06;

  ctx.fillStyle = COLORS.black;

  switch (expression) {
    case 'normal':
      // Oval eyes
      drawOval(ctx, centerX - eyeSpacing, eyeY, eyeSize * 0.8, eyeSize * 1.2);
      drawOval(ctx, centerX + eyeSpacing, eyeY, eyeSize * 0.8, eyeSize * 1.2);
      break;

    case 'happy':
      // Curved happy eyes (arcs)
      ctx.lineWidth = eyeSize * 0.6;
      ctx.strokeStyle = COLORS.black;
      ctx.beginPath();
      ctx.arc(centerX - eyeSpacing, eyeY, eyeSize, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(centerX + eyeSpacing, eyeY, eyeSize, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      break;

    case 'thinking':
      // Eyes looking up
      drawOval(ctx, centerX - eyeSpacing, eyeY - eyeSize * 0.5, eyeSize * 0.8, eyeSize * 1.2);
      drawOval(ctx, centerX + eyeSpacing, eyeY - eyeSize * 0.5, eyeSize * 0.8, eyeSize * 1.2);
      break;

    case 'surprised':
      // Big round eyes
      drawCircle(ctx, centerX - eyeSpacing, eyeY, eyeSize * 1.5);
      drawCircle(ctx, centerX + eyeSpacing, eyeY, eyeSize * 1.5);
      break;

    case 'angry':
      // Narrowed eyes
      drawOval(ctx, centerX - eyeSpacing, eyeY, eyeSize * 1.0, eyeSize * 0.5);
      drawOval(ctx, centerX + eyeSpacing, eyeY, eyeSize * 1.0, eyeSize * 0.5);
      break;

    case 'sleepy':
      // Half-closed eyes (lines)
      ctx.lineWidth = eyeSize * 0.6;
      ctx.strokeStyle = COLORS.black;
      ctx.beginPath();
      ctx.moveTo(centerX - eyeSpacing - eyeSize, eyeY);
      ctx.lineTo(centerX - eyeSpacing + eyeSize, eyeY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(centerX + eyeSpacing - eyeSize, eyeY);
      ctx.lineTo(centerX + eyeSpacing + eyeSize, eyeY);
      ctx.stroke();
      break;
  }
}

function drawOval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}


// --- Ghost Walk Animation ---

const WALK_GHOST_SIZE = CANVAS_SIZE * 0.75;
const WALK_GHOST_Y = (CANVAS_SIZE - WALK_GHOST_SIZE) / 2;

/**
 * Draw the walking ghost for one frame: left→right on frames 0-14, then mirrored
 * right→left on frames 15-29, with a slight vertical bob. Shared by the normal
 * and Christmas sets so both move identically.
 */
function drawWalkGhost(
  ctx: CanvasRenderingContext2D,
  ghostImg: Image | Canvas,
  frame: number,
): void {
  const ghostSize = WALK_GHOST_SIZE;
  const ghostY = WALK_GHOST_Y;
  const totalTravel = CANVAS_SIZE + ghostSize;
  const halfFrames = FRAME_COUNT / 2;

  const isFirstHalf = frame < halfFrames;
  const localFrame = isFirstHalf ? frame : frame - halfFrames;
  const progress = localFrame / halfFrames;

  // Slight vertical bob
  const bobY = Math.sin(progress * Math.PI * 2) * 6;

  if (isFirstHalf) {
    // First half: ghost enters from LEFT, exits RIGHT (as-is)
    const ghostX = -ghostSize + progress * totalTravel;
    ctx.drawImage(ghostImg, ghostX, ghostY + bobY, ghostSize, ghostSize);
  } else {
    // Second half: ghost enters from RIGHT, exits LEFT (mirrored horizontally)
    const ghostX = CANVAS_SIZE - progress * totalTravel;
    ctx.save();
    ctx.translate(ghostX + ghostSize, ghostY + bobY);
    ctx.scale(-1, 1);
    ctx.drawImage(ghostImg, 0, 0, ghostSize, ghostSize);
    ctx.restore();
  }
}

/** Save a full 360x360 frame and its 3x3 split into 120x120 tiles (tile = row * 3 + col). */
function writeFrameAndTiles(canvas: Canvas, outSubdir: string, frame: number): void {
  const buffer = canvas.toBuffer('image/png');
  writeFileSync(join(OUTPUT_DIR, outSubdir, `frame-${String(frame).padStart(2, '0')}.png`), buffer);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const tileCanvas = createCanvas(TILE_SIZE, TILE_SIZE);
      const tileCtx = tileCanvas.getContext('2d');
      const srcX = col * TILE_SIZE;
      const srcY = row * TILE_SIZE;
      tileCtx.drawImage(canvas, srcX, srcY, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);

      const tileIndex = row * 3 + col;
      const tileBuffer = tileCanvas.toBuffer('image/png', { compressionLevel: 9 });
      writeFileSync(
        join(OUTPUT_DIR, 'tiles', outSubdir, `frame-${String(frame).padStart(2, '0')}-tile-${tileIndex}.png`),
        tileBuffer
      );
    }
  }
}

async function generateGhostWalkFrames(
  iconFile: string,
  bgColor: string,
  outSubdir: string,
): Promise<void> {
  console.log(`👻 Generating ghost walk animation (${outSubdir})...`);

  const ghostIconPath = join(ASSETS_DIR, iconFile);
  const ghostImg = await loadImage(ghostIconPath);

  // Output dirs
  mkdirSync(join(OUTPUT_DIR, outSubdir), { recursive: true });
  mkdirSync(join(OUTPUT_DIR, 'tiles', outSubdir), { recursive: true });

  for (let frame = 0; frame < FRAME_COUNT; frame++) {
    const canvas = createCanvas(CANVAS_SIZE, CANVAS_SIZE);
    const ctx = canvas.getContext('2d');

    // Background (matches icon background exactly)
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    drawWalkGhost(ctx, ghostImg, frame);
    writeFrameAndTiles(canvas, outSubdir, frame);
  }

  console.log(`   ✅ ${FRAME_COUNT} frames + ${FRAME_COUNT * 9} tiles generated`);
}

// --- Christmas Edition ---
//
// Input contract (user-supplied art, drawn from the matching base image):
//   assets/christmas/ghost_icon_new_new.png   → ghost-walk-christmas
//   assets/christmas/ghost_icon_worried.png   → ghost-walk-worried-christmas
//   assets/christmas/ghost_icon_onfire_new.png → ghost-walk-fire-christmas
// Rules (a violation fails that set and names the file and rule):
//   1. PNG, square, at least 1024x1024, fully opaque.
//   2. Same framing as the base: the ghost's white body in the lower half keeps the
//      base's size and position (within 24 px at 2048; flames and hat may change).
//   3. The hat stays inside the image: only background within 16 px (scaled to the
//      input size) of every edge.
//   4. Flat background: every border pixel within 16 per RGB channel of the
//      per-channel median of that border ring. No painted snow; snow is code.
//   5. A plain Santa hat on the head (judged by eye in the previews).

const CHRISTMAS_DIR = join(ASSETS_DIR, 'christmas');
const MANIFEST_PATH = join(OUTPUT_DIR, 'tiles', 'christmas-manifest.json');
const BORDER_TOLERANCE = 16;
const FRAMING_TOLERANCE = 24; // px at 2048, scaled

const CHRISTMAS_SETS = [
  { file: 'ghost_icon_new_new.png', outSubdir: 'ghost-walk-christmas' },
  { file: 'ghost_icon_worried.png', outSubdir: 'ghost-walk-worried-christmas' },
  { file: 'ghost_icon_onfire_new.png', outSubdir: 'ghost-walk-fire-christmas' },
];

type RGB = [number, number, number];

interface ChristmasManifest {
  version: 1;
  sets: Record<string, { source: string; placeholder: boolean; sha256: string; background: string }>;
  keys?: Record<string, { source: string; placeholder: boolean; sha256: string; centre: string }>;
}

class ContractError extends Error {}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function toHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function imageToCanvas(img: Image | Canvas): Canvas {
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext('2d').drawImage(img, 0, 0);
  return canvas;
}

function borderMargin(side: number): number {
  return Math.max(1, Math.round((BORDER_TOLERANCE * side) / 2048));
}

/** Per-channel median of the border ring and the largest channel deviation from it. */
function sampleBorder(data: Uint8ClampedArray, side: number): { bg: RGB; maxDeviation: number; worst: string } {
  const margin = borderMargin(side);
  const channels: number[][] = [[], [], []];
  const ring: number[] = [];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x >= margin && x < side - margin && y >= margin && y < side - margin) continue;
      const i = (y * side + x) * 4;
      ring.push(i);
      channels[0].push(data[i]);
      channels[1].push(data[i + 1]);
      channels[2].push(data[i + 2]);
    }
  }
  const bg = channels.map((c) => {
    c.sort((a, b) => a - b);
    return c[c.length >> 1];
  }) as RGB;

  let maxDeviation = 0;
  let worst = '';
  for (const i of ring) {
    const d = Math.max(Math.abs(data[i] - bg[0]), Math.abs(data[i + 1] - bg[1]), Math.abs(data[i + 2] - bg[2]));
    if (d > maxDeviation) {
      maxDeviation = d;
      const p = i / 4;
      worst = `(${p % side}, ${Math.floor(p / side)})`;
    }
  }
  return { bg, maxDeviation, worst };
}

/**
 * Bounding box of the ghost's white body in the lower half of the image. Coloured
 * parts (flames, hat) are ignored so the check measures the ghost itself.
 */
function lowerHalfBodyBox(data: Uint8ClampedArray, side: number): { x0: number; x1: number; y1: number } {
  let x0 = side, x1 = -1, y1 = -1;
  for (let y = side >> 1; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 4;
      if (data[i] >= 200 && data[i + 1] >= 200 && data[i + 2] >= 200) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x0, x1, y1 };
}

/** Enforce contract rules 1-4 on a Christmas input. Returns the sampled background. */
function checkChristmasInput(input: Canvas, base: Canvas, label: string): RGB {
  const side = input.width;
  if (input.width !== input.height) {
    throw new ContractError(`${label}: rule 1 (square) — image is ${input.width}x${input.height}`);
  }
  if (side < 1024) {
    throw new ContractError(`${label}: rule 1 (at least 1024x1024) — image is ${side}x${side}`);
  }
  const data = input.getContext('2d').getImageData(0, 0, side, side).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      const p = (i - 3) / 4;
      throw new ContractError(`${label}: rule 1 (fully opaque) — alpha ${data[i]} at (${p % side}, ${Math.floor(p / side)})`);
    }
  }

  const { bg, maxDeviation, worst } = sampleBorder(data, side);
  if (maxDeviation > BORDER_TOLERANCE) {
    throw new ContractError(
      `${label}: rule 3/4 (only flat background within ${borderMargin(side)} px of every edge) — ` +
      `pixel at ${worst} differs from background ${toHex(bg)} by ${maxDeviation} (limit ${BORDER_TOLERANCE})`
    );
  }

  // Rule 2: compare the body/tail box with the base at the same scale
  const baseScaled = createCanvas(side, side);
  baseScaled.getContext('2d').drawImage(base, 0, 0, side, side);
  const baseData = baseScaled.getContext('2d').getImageData(0, 0, side, side).data;
  const a = lowerHalfBodyBox(data, side);
  const b = lowerHalfBodyBox(baseData, side);
  const tolerance = Math.round((FRAMING_TOLERANCE * side) / 2048);
  const off = Math.max(Math.abs(a.x0 - b.x0), Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1));
  if (off > tolerance) {
    throw new ContractError(
      `${label}: rule 2 (same framing as the base) — lower-half white body x ${a.x0}-${a.x1}, bottom ${a.y1}; ` +
      `base x ${b.x0}-${b.x1}, bottom ${b.y1} (off by ${off} px, limit ${tolerance})`
    );
  }
  return bg;
}

/**
 * TEMPORARY placeholder hat for pipeline testing only. Crude on purpose and marked
 * "TEMP"; build-release.sh refuses to package sets generated with it.
 */
function drawPlaceholderHat(base: Canvas): Canvas {
  const side = base.width;
  const s = side / 2048;
  const canvas = imageToCanvas(base);
  const ctx = canvas.getContext('2d');
  const cx = 1040 * s;
  const bandY = 640 * s;

  ctx.fillStyle = '#d42a2a';
  ctx.beginPath();
  ctx.moveTo(cx - 330 * s, bandY);
  ctx.lineTo(cx + 330 * s, bandY);
  ctx.lineTo(cx + 260 * s, 220 * s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - 360 * s, bandY - 40 * s, 720 * s, 120 * s);
  ctx.beginPath();
  ctx.arc(cx + 260 * s, 220 * s, 80 * s, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d42a2a';
  ctx.font = `bold ${Math.round(96 * s)}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TEMP', cx, bandY + 20 * s);
  return canvas;
}

/**
 * Key out the flat background so snow behind the ghost stays visible. Pixels within
 * the border tolerance become transparent; a soft ramp up to 3x that keeps edges smooth.
 */
function keyOutBackground(input: Canvas, bg: RGB): Canvas {
  const side = input.width;
  const out = imageToCanvas(input);
  const ctx = out.getContext('2d');
  const image = ctx.getImageData(0, 0, side, side);
  const d = image.data;
  const lo = BORDER_TOLERANCE;
  const hi = BORDER_TOLERANCE * 3;
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2]));
    if (dist <= lo) d[i + 3] = 0;
    else if (dist < hi) d[i + 3] = Math.round((255 * (dist - lo)) / (hi - lo));
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

// --- Snow ---
// Same seed for every Christmas set, so a health switch at frame 0 never moves a flake.
// Every flake falls exactly one wrap height per 30-frame loop (frame 30 == frame 0) and
// sways with an integer period, so the loop is seamless. Snow is drawn in canvas space,
// outside the ghost's mirror transform, so it always falls straight down.

const SNOW_SEED = 0x6b69726f; // "kiro"
const SNOW_COLUMNS = 7;
const SNOW_ROWS = 4;
const SNOW_RADII = [2.5, 3.5, 5];
const SNOW_ALPHAS = [0.7, 0.85, 1.0];
const SNOW_R_MAX = Math.max(...SNOW_RADII);
const SNOW_WRAP = CANVAS_SIZE + 2 * SNOW_R_MAX;

interface Flake { x0: number; y0: number; r: number; alpha: number; sway: number; m: number; phase: number }

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSnowflakes(): Flake[] {
  const rand = mulberry32(SNOW_SEED);
  const flakes: Flake[] = [];
  for (let row = 0; row < SNOW_ROWS; row++) {
    for (let col = 0; col < SNOW_COLUMNS; col++) {
      const size = Math.floor(rand() * SNOW_RADII.length);
      flakes.push({
        x0: ((col + rand()) * CANVAS_SIZE) / SNOW_COLUMNS,
        y0: ((row + rand()) * SNOW_WRAP) / SNOW_ROWS,
        r: SNOW_RADII[size],
        alpha: SNOW_ALPHAS[size],
        sway: 3 + rand() * 3,
        m: 1 + Math.floor(rand() * 2),
        phase: rand() * Math.PI * 2,
      });
    }
  }
  return flakes;
}

const SNOWFLAKES = makeSnowflakes();

function drawSnow(ctx: CanvasRenderingContext2D, frame: number): void {
  for (const f of SNOWFLAKES) {
    const y = ((f.y0 + (SNOW_WRAP * frame) / FRAME_COUNT) % SNOW_WRAP) - SNOW_R_MAX;
    const x = f.x0 + f.sway * Math.sin((2 * Math.PI * f.m * frame) / FRAME_COUNT + f.phase);
    ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function readManifest(): ChristmasManifest {
  if (!existsSync(MANIFEST_PATH)) return { version: 1, sets: {} };
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as ChristmasManifest;
}

/**
 * Generate one Christmas set from assets/christmas/<baseFile>, or from the base image
 * with a temporary placeholder hat when allowed. Returns false when the set was skipped.
 */
async function generateChristmasWalkFrames(
  baseFile: string,
  outSubdir: string,
  allowPlaceholder: boolean,
  manifest: ChristmasManifest,
): Promise<boolean> {
  const basePath = join(ASSETS_DIR, baseFile);
  const christmasPath = join(CHRISTMAS_DIR, baseFile);
  const base = imageToCanvas(await loadImage(basePath));

  let input: Canvas;
  let placeholder: boolean;
  let source: string;
  let hash: string;
  if (existsSync(christmasPath)) {
    input = imageToCanvas(await loadImage(christmasPath));
    placeholder = false;
    source = relative(REPO_DIR, christmasPath);
    hash = sha256(christmasPath);
  } else if (allowPlaceholder) {
    input = drawPlaceholderHat(base);
    placeholder = true;
    source = `${relative(REPO_DIR, basePath)} (placeholder hat)`;
    hash = sha256(basePath);
  } else {
    console.warn(`⚠️  ${relative(REPO_DIR, christmasPath)} not found — ${outSubdir} left unchanged (use --christmas-placeholder for a temporary hat)`);
    return false;
  }

  console.log(`🎄 Generating ${outSubdir} from ${source}${placeholder ? ' — TEMPORARY PLACEHOLDER' : ''}...`);
  const bg = checkChristmasInput(input, base, source);
  const ghost = keyOutBackground(input, bg);
  const bgHex = toHex(bg);

  mkdirSync(join(OUTPUT_DIR, outSubdir), { recursive: true });
  mkdirSync(join(OUTPUT_DIR, 'tiles', outSubdir), { recursive: true });

  for (let frame = 0; frame < FRAME_COUNT; frame++) {
    const canvas = createCanvas(CANVAS_SIZE, CANVAS_SIZE);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    drawSnow(ctx, frame);
    drawWalkGhost(ctx, ghost, frame);

    // Snap near-background pixels to the exact background so the 9 keys join without noise
    const image = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - bg[0]) <= BORDER_TOLERANCE && Math.abs(d[i + 1] - bg[1]) <= BORDER_TOLERANCE && Math.abs(d[i + 2] - bg[2]) <= BORDER_TOLERANCE) {
        d[i] = bg[0];
        d[i + 1] = bg[1];
        d[i + 2] = bg[2];
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);

    writeFrameAndTiles(canvas, outSubdir, frame);
  }

  manifest.sets[outSubdir] = { source, placeholder, sha256: hash, background: bgHex };
  console.log(`   ✅ ${FRAME_COUNT} frames + ${FRAME_COUNT * 9} tiles generated (background ${bgHex})`);
  return true;
}

async function generateChristmasSets(allowPlaceholder: boolean): Promise<boolean> {
  const manifest = readManifest();
  let ok = true;
  let generated = 0;
  for (const set of CHRISTMAS_SETS) {
    try {
      if (await generateChristmasWalkFrames(set.file, set.outSubdir, allowPlaceholder, manifest)) generated++;
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      console.error(`❌ ${error.message}`);
      console.error(`   ${set.outSubdir} left unchanged.`);
      ok = false;
    }
  }
  if (generated > 0) writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  return ok;
}

// --- Christmas key faces ---
//
// Input contract (user-supplied, text-free backgrounds, one per README layout page):
//   assets/christmas/keys/page-1.png  → page 1 Snippets & Controls (deep green centre, holly border)
//   assets/christmas/keys/page-2.png  → page 2 Utility Controls and Ask Kiro (deep red centre, candy-cane border)
//   assets/christmas/keys/page-3.png  → page 3 Prompt Commands (dark Kiro-purple centre, snowflake/star border)
// Rules (a violation fails that page and names the file and rule):
//   K1. PNG, square, at least 1024x1024, fully opaque.
//   K2. Flat centre: every pixel of the central 60 % square within 24 per RGB channel of
//       its per-channel median. Decoration only in the outer 15 % band on each side.
//   K3. Dark centre: the median centre colour has at least 4.5:1 contrast with white,
//       because the plugin draws the key's label on it in white.
//   K4. No text, emoji or snow in the art (judged by eye in the label preview).
// Output: assets/sprites/keys/christmas/page-N.png at the key size, 116x116.

const KEY_INPUT_DIR = join(CHRISTMAS_DIR, 'keys');
const KEY_OUTPUT_DIR = join(OUTPUT_DIR, 'keys', 'christmas');
const KEY_FACE_SIZE = 116; // PluginImageSize.Width116, the MX Creative Console key
const KEY_CENTRE_SHARE = 0.6;
const KEY_CENTRE_TOLERANCE = 24;
const KEY_MIN_CONTRAST = 4.5;

const KEY_PAGES = [
  { file: 'page-1.png', placeholderCentre: '#0f4a2a', placeholderBorder: '#c62828' },
  { file: 'page-2.png', placeholderCentre: '#7a1414', placeholderBorder: '#f5f5f5' },
  { file: 'page-3.png', placeholderCentre: '#2a1352', placeholderBorder: '#ffd54f' },
];

function relativeLuminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Enforce key rules K1-K3. Returns the median centre colour. */
function checkKeyInput(input: Canvas, label: string): RGB {
  const side = input.width;
  if (input.width !== input.height) {
    throw new ContractError(`${label}: rule K1 (square) — image is ${input.width}x${input.height}`);
  }
  if (side < 1024) {
    throw new ContractError(`${label}: rule K1 (at least 1024x1024) — image is ${side}x${side}`);
  }
  const data = input.getContext('2d').getImageData(0, 0, side, side).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      const p = (i - 3) / 4;
      throw new ContractError(`${label}: rule K1 (fully opaque) — alpha ${data[i]} at (${p % side}, ${Math.floor(p / side)})`);
    }
  }

  const lo = Math.round((side * (1 - KEY_CENTRE_SHARE)) / 2);
  const hi = side - lo;
  const channels: number[][] = [[], [], []];
  for (let y = lo; y < hi; y++) {
    for (let x = lo; x < hi; x++) {
      const i = (y * side + x) * 4;
      channels[0].push(data[i]);
      channels[1].push(data[i + 1]);
      channels[2].push(data[i + 2]);
    }
  }
  const centre = channels.map((c) => {
    const sorted = Float64Array.from(c).sort();
    return sorted[sorted.length >> 1];
  }) as RGB;

  for (let y = lo; y < hi; y++) {
    for (let x = lo; x < hi; x++) {
      const i = (y * side + x) * 4;
      const d = Math.max(Math.abs(data[i] - centre[0]), Math.abs(data[i + 1] - centre[1]), Math.abs(data[i + 2] - centre[2]));
      if (d > KEY_CENTRE_TOLERANCE) {
        throw new ContractError(
          `${label}: rule K2 (flat centre, central ${KEY_CENTRE_SHARE * 100} % square) — pixel at (${x}, ${y}) ` +
          `differs from the centre colour ${toHex(centre)} by ${d} (limit ${KEY_CENTRE_TOLERANCE})`
        );
      }
    }
  }

  const contrast = 1.05 / (relativeLuminance(centre) + 0.05);
  if (contrast < KEY_MIN_CONTRAST) {
    throw new ContractError(
      `${label}: rule K3 (dark centre) — centre colour ${toHex(centre)} has ${contrast.toFixed(2)}:1 contrast ` +
      `with white text (minimum ${KEY_MIN_CONTRAST}:1)`
    );
  }
  return centre;
}

/**
 * TEMPORARY placeholder key background for pipeline testing only. Crude on purpose and
 * marked "TEMP"; build-release.sh refuses to package faces generated with it.
 */
function drawPlaceholderKey(centre: string, border: string): Canvas {
  const side = 1024;
  const band = Math.round(side * 0.15);
  const canvas = createCanvas(side, side);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = centre;
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = border;
  for (let i = 0; i < 8; i++) {
    const t = band / 2 + (i * (side - band)) / 7;
    for (const [x, y] of [[t, band / 2], [t, side - band / 2], [band / 2, t], [side - band / 2, t]]) {
      ctx.beginPath();
      ctx.arc(x, y, band * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.font = `bold ${Math.round(band * 0.5)}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffeb3b';
  ctx.fillText('TEMP', side / 2, side - band / 2);
  return canvas;
}

/** Downscale by repeated halving, then once to the target size, for a clean small image. */
function downscale(input: Canvas, size: number): Canvas {
  let current = input;
  while (current.width / 2 >= size) {
    const half = createCanvas(Math.round(current.width / 2), Math.round(current.height / 2));
    const ctx = half.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(current, 0, 0, half.width, half.height);
    current = half;
  }
  const out = createCanvas(size, size);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(current, 0, 0, size, size);
  return out;
}

async function generateChristmasKeyFaces(allowPlaceholder: boolean): Promise<boolean> {
  const manifest = readManifest();
  manifest.keys ??= {};
  let ok = true;
  let generated = 0;
  mkdirSync(KEY_OUTPUT_DIR, { recursive: true });
  for (const page of KEY_PAGES) {
    const inputPath = join(KEY_INPUT_DIR, page.file);
    const name = page.file.replace(/\.png$/, '');
    let input: Canvas;
    let placeholder: boolean;
    let source: string;
    let hash: string;
    if (existsSync(inputPath)) {
      input = imageToCanvas(await loadImage(inputPath));
      placeholder = false;
      source = relative(REPO_DIR, inputPath);
      hash = sha256(inputPath);
    } else if (allowPlaceholder) {
      input = drawPlaceholderKey(page.placeholderCentre, page.placeholderBorder);
      placeholder = true;
      source = `${relative(REPO_DIR, inputPath)} (placeholder)`;
      hash = createHash('sha256').update(input.toBuffer('image/png')).digest('hex');
    } else {
      console.warn(`⚠️  ${relative(REPO_DIR, inputPath)} not found — key face ${name} left unchanged (use --christmas-placeholder for a temporary face)`);
      continue;
    }

    try {
      console.log(`🎄 Generating key face ${name} from ${source}${placeholder ? ' — TEMPORARY PLACEHOLDER' : ''}...`);
      const centre = checkKeyInput(input, source);
      const out = downscale(input, KEY_FACE_SIZE);
      writeFileSync(join(KEY_OUTPUT_DIR, page.file), out.toBuffer('image/png', { compressionLevel: 9 }));
      manifest.keys[name] = { source, placeholder, sha256: hash, centre: toHex(centre) };
      generated++;
      console.log(`   ✅ ${KEY_FACE_SIZE}x${KEY_FACE_SIZE} face written (centre ${toHex(centre)})`);
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      console.error(`❌ ${error.message}`);
      console.error(`   Key face ${name} left unchanged.`);
      ok = false;
    }
  }
  if (generated > 0) writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  return ok;
}

// --- Ghost Face Variants ---

function generateGhostFaces(): void {
  console.log('👻 Generating ghost face variants...');

  const expressions: Array<'normal' | 'happy' | 'thinking' | 'surprised' | 'angry' | 'sleepy'> = [
    'normal', 'happy', 'thinking', 'surprised', 'angry', 'sleepy',
  ];

  const ghostSize = CANVAS_SIZE * 0.7;
  const ghostX = (CANVAS_SIZE - ghostSize) / 2;
  const ghostY = (CANVAS_SIZE - ghostSize) / 2;

  for (const expression of expressions) {
    const canvas = createCanvas(CANVAS_SIZE, CANVAS_SIZE);
    const ctx = canvas.getContext('2d');

    // Purple background
    ctx.fillStyle = COLORS.purple;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    drawGhost(ctx, ghostX, ghostY, ghostSize, expression);

    const buffer = canvas.toBuffer('image/png');
    writeFileSync(join(OUTPUT_DIR, 'ghost-faces', `${expression}.png`), buffer);
  }

  console.log(`   ✅ ${expressions.length} face variants generated`);
}

// --- Fire Animation ---

function generateFireFrames(): void {
  console.log('🔥 Generating fire animation...');

  const fireFrameCount = 20;

  for (let frame = 0; frame < fireFrameCount; frame++) {
    const canvas = createCanvas(CANVAS_SIZE, CANVAS_SIZE);
    const ctx = canvas.getContext('2d');

    const progress = frame / fireFrameCount;

    // Dark background with fire gradient
    ctx.fillStyle = '#1a0000';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Draw fire flames (multiple layers)
    const flameCount = 8;
    for (let i = 0; i < flameCount; i++) {
      const flameProgress = (progress + i / flameCount) % 1;
      const flameX = (i / flameCount) * CANVAS_SIZE;
      const flameHeight = CANVAS_SIZE * (0.4 + Math.sin(flameProgress * Math.PI * 2 + i) * 0.3);
      const flameY = CANVAS_SIZE - flameHeight;

      // Flame gradient
      const gradient = ctx.createLinearGradient(flameX, CANVAS_SIZE, flameX, flameY);
      gradient.addColorStop(0, COLORS.fireRed);
      gradient.addColorStop(0.4, COLORS.fireOrange);
      gradient.addColorStop(0.8, COLORS.fireYellow);
      gradient.addColorStop(1, 'rgba(253, 224, 71, 0)');

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(flameX - 30, CANVAS_SIZE);
      ctx.quadraticCurveTo(
        flameX + Math.sin(flameProgress * Math.PI * 3) * 15,
        flameY,
        flameX + 30,
        CANVAS_SIZE
      );
      ctx.fill();
    }

    // Warning text
    ctx.fillStyle = COLORS.white;
    ctx.font = 'bold 28px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('Session çok uzadı!', CANVAS_SIZE / 2, CANVAS_SIZE * 0.35);
    ctx.font = '20px Arial';
    ctx.fillText('Yeni session aç', CANVAS_SIZE / 2, CANVAS_SIZE * 0.45);

    // Save full frame
    const buffer = canvas.toBuffer('image/png');
    writeFileSync(join(OUTPUT_DIR, 'fire', `frame-${String(frame).padStart(2, '0')}.png`), buffer);

    // Split into tiles
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const tileCanvas = createCanvas(TILE_SIZE, TILE_SIZE);
        const tileCtx = tileCanvas.getContext('2d');
        const srcX = col * TILE_SIZE;
        const srcY = row * TILE_SIZE;
        tileCtx.drawImage(canvas, srcX, srcY, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);

        const tileIndex = row * 3 + col;
        const tileBuffer = tileCanvas.toBuffer('image/png');
        writeFileSync(
          join(OUTPUT_DIR, 'tiles', 'fire', `frame-${String(frame).padStart(2, '0')}-tile-${tileIndex}.png`),
          tileBuffer
        );
      }
    }
  }

  console.log(`   ✅ ${fireFrameCount} frames + ${fireFrameCount * 9} tiles generated`);
}


// --- Button Templates ---

function generateButtonTemplates(): void {
  console.log('🔘 Generating button templates...');

  const buttons = [
    { label: 'Eleştir', icon: '🔍', color: '#7C3AED' },
    { label: 'Refactor', icon: '♻️', color: '#7C3AED' },
    { label: 'Test Yaz', icon: '🧪', color: '#7C3AED' },
    { label: 'Açıkla', icon: '💡', color: '#7C3AED' },
    { label: 'Fix Bug', icon: '🐛', color: '#7C3AED' },
    { label: 'Optimize', icon: '⚡', color: '#7C3AED' },
    { label: 'Review', icon: '👀', color: '#7C3AED' },
    { label: 'Dokümante', icon: '📝', color: '#7C3AED' },
    { label: 'Basitleştir', icon: '✂️', color: '#7C3AED' },
    // Response buttons
    { label: 'Trust', icon: '✅', color: '#16A34A' },
    { label: 'Cancel', icon: '❌', color: '#DC2626' },
    { label: 'Keep Going', icon: '▶️', color: '#2563EB' },
    { label: 'New Session', icon: '🆕', color: '#D97706' },
    { label: 'Compact', icon: '📦', color: '#D97706' },
  ];

  mkdirSync(join(OUTPUT_DIR, 'buttons'), { recursive: true });

  for (const btn of buttons) {
    const canvas = createCanvas(TILE_SIZE, TILE_SIZE);
    const ctx = canvas.getContext('2d');

    // Background with rounded corners effect
    ctx.fillStyle = btn.color;
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);

    // Darker border
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, TILE_SIZE - 2, TILE_SIZE - 2);

    // Icon (centered, upper area)
    ctx.font = '36px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.white;
    ctx.fillText(btn.icon, TILE_SIZE / 2, TILE_SIZE * 0.45);

    // Label (centered, lower area)
    ctx.font = 'bold 14px Arial';
    ctx.fillStyle = COLORS.white;
    ctx.fillText(btn.label, TILE_SIZE / 2, TILE_SIZE * 0.75);

    const safeName = btn.label.toLowerCase().replace(/\s+/g, '-');
    const buffer = canvas.toBuffer('image/png');
    writeFileSync(join(OUTPUT_DIR, 'buttons', `${safeName}.png`), buffer);
  }

  console.log(`   ✅ ${buttons.length} button templates generated`);
}

// --- Main ---
//
// Flags:
//   --christmas-only         generate only the three Christmas sets and the key faces
//   --christmas-placeholder  use a TEMPORARY hat / key face where an assets/christmas/ input is missing

(async () => {
  const args = process.argv.slice(2);
  const christmasOnly = args.includes('--christmas-only');
  const allowPlaceholder = args.includes('--christmas-placeholder');

  console.log('🎨 MX Kiro Sprite Generator');
  console.log('===========================\n');

  if (!christmasOnly) {
    await generateGhostWalkFrames('ghost_icon_new_new.png', '#9145fd', 'ghost-walk');
    await generateGhostWalkFrames('ghost_icon_thinking.png', '#9145fd', 'ghost-walk-thinking');
    await generateGhostWalkFrames('ghost_icon_worried.png', '#9145fd', 'ghost-walk-worried');
    await generateGhostWalkFrames('ghost_icon_onfire_new.png', '#9143fb', 'ghost-walk-fire');
  }

  const christmasOk = await generateChristmasSets(allowPlaceholder);
  const keysOk = await generateChristmasKeyFaces(allowPlaceholder);

  if (!christmasOnly) {
    generateGhostFaces();
    generateFireFrames();
    generateButtonTemplates();
  }

  if (!christmasOk || !keysOk) {
    console.error('\n❌ Some Christmas inputs break the art contract (see above).');
    process.exit(1);
  }

  console.log('\n✅ All sprites generated!');
  console.log(`   Output: ${OUTPUT_DIR}`);
})();
