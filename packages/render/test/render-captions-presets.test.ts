import { writeFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { canvasSize, type EditPlan } from '@reelsmith/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createNapiSurface } from '../src/adapters/napi-surface.adapter.js';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

/**
 * Caption treatments on the real engine (CanvasKit captions, napi frames): the plates are
 * drawn where the paint says. Set RENDER_STILLS_DIR=<folder> to also save one still per
 * treatment kind for review.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const SIZE = canvasSize('9:16');
const made: string[] = [];

function presetPlan(preset: string): EditPlan {
  return {
    ...fixturePlan,
    style: { ...fixturePlan.style, id: 'presets-fixture' },
    captions: { ...fixturePlan.captions, preset },
  };
}

/** Renders 21 frames; returns the last frame and the caption paint it shows. */
async function lastFrame(plan: EditPlan, stylesDir = STYLES_DIR) {
  const paints: CaptionPaint[] = [];
  const harness = fakeHarness(
    {
      createPainter: async (options) => {
        const painter = await createCanvasKitPainter(options);
        return {
          ...painter,
          paintCaption: (paint: CaptionPaint) => {
            paints.push(paint);
            return painter.paintCaption(paint);
          },
        };
      },
      createSurface: (size) => createNapiSurface(size),
      skipSpeakerOverOwnFootage: false,
    },
    stylesDir,
  );
  const sink = recordingSink();
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: 21, mask: false }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (sink.last.frame === undefined) throw new Error('no frame');
  return { frame: sink.last.frame, paint: paints.at(-1) };
}

function pixel(frame: Uint8Array, x: number, y: number): number[] {
  const at = (Math.round(y) * SIZE.width + Math.round(x)) * 4;
  return [frame[at] ?? -1, frame[at + 1] ?? -1, frame[at + 2] ?? -1];
}

afterAll(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('caption treatments (real engine)', { timeout: 60_000 }, () => {
  it('draws a box plate in its colour behind the text', async () => {
    const { frame, paint } = await lastFrame(presetPlan('box-line'));
    const plate = paint?.plates[0];
    if (plate === undefined) throw new Error('expected a plate');
    // Vertical centre of the plate, inside its left padding (24 px), clear of any glyph.
    const probe = pixel(frame, plate.rect.x + 12, plate.rect.y + plate.rect.height / 2);
    const [r, g, b] = [0xff, 0xe1, 0x4d];
    expect(Math.abs((probe[0] ?? 0) - r)).toBeLessThanOrEqual(2);
    expect(Math.abs((probe[1] ?? 0) - g)).toBeLessThanOrEqual(2);
    expect(Math.abs((probe[2] ?? 0) - b)).toBeLessThanOrEqual(2);
  });
});

/** One preset per treatment kind, in a copy of the presets fixture. */
const KINDS: Record<string, Record<string, unknown>> = {
  none: { kind: 'none' },
  soft: { kind: 'soft' },
  strong: { kind: 'strong' },
  outline: { kind: 'outline' },
  'box-line': { kind: 'box', shape: 'line', color: '#FFE14D', radiusPx: 18, padX: 24, padY: 6 },
  'box-block': { kind: 'box', shape: 'block', color: '#111111', radiusPx: 24, padX: 28, padY: 10 },
};

async function treatmentStyles(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-treatments-'));
  made.push(dir);
  await cp(join(STYLES_DIR, 'presets-fixture'), join(dir, 'presets-fixture'), { recursive: true });
  const path = join(dir, 'presets-fixture', 'captions.json');
  const json = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  const presets: Record<string, unknown> = { ...(json.presets as object) };
  for (const [id, treatment] of Object.entries(KINDS)) {
    const dark = id === 'box-line' ? { color: '#111111', highlightColor: '#D7263D' } : {};
    presets[id] = { label: id, treatment, ...dark };
  }
  await writeFile(path, JSON.stringify({ ...json, presets }));
  return dir;
}

function save(frame: Uint8Array, name: string): void {
  const image = createCanvas(SIZE.width, SIZE.height);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, SIZE.width, SIZE.height), 0, 0);
  writeFileSync(join(OUT ?? '.', name), image.toBuffer('image/png'));
}

describe.skipIf(OUT === undefined)('treatment review stills', { timeout: 120_000 }, () => {
  it.each(Object.keys(KINDS))('saves the %s still', async (id) => {
    const { frame } = await lastFrame(presetPlan(id), await treatmentStyles());
    save(frame, `treatment-${id}.png`);
  });
});
