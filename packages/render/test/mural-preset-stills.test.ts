import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { canvasSize, CanvasSchema, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { onCanvas } from './fixtures/phase2-scenes.js';
import { fixtureAnalysis, fixturePlan } from './render-harness.js';

/**
 * Review stills: set RENDER_STILLS_DIR=<folder> to save one frame of every Mural caption preset
 * on every canvas, at 1.33 s ("this" being said, "tells" an emphasis word), so timed presets show
 * mid-motion. Each frame is also compared with the same frame without captions: no caption ink
 * may land in the bottom 20 % or the side 12 % (the safe zone), or touch the top edge. Skipped
 * otherwise (80 renders).
 */
const OUT = process.env.RENDER_STILLS_DIR;
const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));
const renderer = createRenderer({ stylesDir: STYLES });
const PRESETS = [
  'classic',
  'karaoke-box',
  'word-pop',
  'reveal',
  'keyword',
  'word-cut',
  'marker-sweep',
  'karaoke-fill',
  'soft-build',
  'handwritten',
  'minimal',
  'bold-stack',
  'neon',
  'word-boxes',
  'gradient',
];
/** Frame 40 at 30 fps: 1333 ms. */
const FRAMES = 41;
/** A strong change in any channel: caption text, outline, plate or glow core, not a soft shadow. */
const INK = 64;

function planFor(preset: string | undefined): EditPlan {
  const captions =
    preset === undefined
      ? { ...fixturePlan.captions, enabled: false }
      : { ...fixturePlan.captions, preset, emphasis: [1, 10, 18] };
  return { ...fixturePlan, captions, style: { ...fixturePlan.style, id: 'mural' } };
}

function save(frame: Uint8Array, canvas: Canvas, name: string): void {
  const { width, height } = canvasSize(canvas);
  const image = createCanvas(width, height);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, width, height), 0, 0);
  writeFileSync(join(OUT ?? '.', name), image.toBuffer('image/png'));
}

async function frameOf(preset: string | undefined, canvas: Canvas): Promise<Uint8Array> {
  const sink = recordingSink();
  const size = canvasSize(canvas);
  const result = await renderer.render({
    plan: onCanvas(canvas, planFor(preset)),
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: FRAMES, size, mask: false }),
    sink,
  });
  if (!result.ok) throw new Error(`${preset ?? 'no captions'} ${canvas}: ${result.error.message}`);
  if (sink.last.frame === undefined) throw new Error('no frame');
  return sink.last.frame;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function grow(box: Box | undefined, x: number, y: number): Box {
  if (box === undefined) return { x0: x, y0: y, x1: x, y1: y };
  const { x0, y0, x1, y1 } = box;
  return { x0: Math.min(x0, x), y0: Math.min(y0, y), x1: Math.max(x1, x), y1: Math.max(y1, y) };
}

/** Where `frame` differs strongly from `bare`; undefined when nowhere. */
function inkBox(pair: { frame: Uint8Array; bare: Uint8Array }, width: number): Box | undefined {
  const { frame, bare } = pair;
  let box: Box | undefined;
  for (let i = 0; i < frame.length; i += 4) {
    const delta = [0, 1, 2].map((c) => Math.abs((frame[i + c] ?? 0) - (bare[i + c] ?? 0)));
    if (Math.max(...delta) > INK) box = grow(box, (i / 4) % width, Math.floor(i / 4 / width));
  }
  return box;
}

function expectSafe(pair: { frame: Uint8Array; bare: Uint8Array }, canvas: Canvas, id: string) {
  const { width, height } = canvasSize(canvas);
  const ink = inkBox(pair, width);
  const where = `${id} on ${canvas}: ink ${JSON.stringify(ink)}`;
  expect(ink, where).toBeDefined();
  const side = Math.round(width * 0.12);
  expect(ink?.x0, where).toBeGreaterThanOrEqual(side);
  expect(ink?.x1, where).toBeLessThan(width - side);
  expect(ink?.y0, where).toBeGreaterThan(0);
  expect(ink?.y1, where).toBeLessThan(Math.round(height * 0.8));
}

describe.skipIf(OUT === undefined)('Mural caption preset stills', { timeout: 600_000 }, () => {
  it.each(CanvasSchema.options)('every preset on %s stays in the safe zone', async (canvas) => {
    mkdirSync(OUT ?? '.', { recursive: true });
    const bare = await frameOf(undefined, canvas);
    for (const preset of PRESETS) {
      const frame = await frameOf(preset, canvas);
      save(frame, canvas, `${preset}-${canvas.replace(':', 'x')}.png`);
      expectSafe({ frame, bare }, canvas, preset);
    }
  });
});
