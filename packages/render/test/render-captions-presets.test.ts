import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { layoutCaptionPage } from '../src/domain/caption-layout.js';
import { captionLookFor, captionPaintFor, captionTextArea } from '../src/domain/caption-paint.js';
import { parseCaptionPresets } from '../src/domain/caption-presets.js';
import { frameLayout } from '../src/domain/frame-layout.js';
import {
  fixtureWithPresets,
  isColour,
  lastFrame,
  pixel,
  presetPlan,
  saveStill,
  SIZE,
} from './caption-render-helpers.js';
import { STYLES_DIR } from './render-harness.js';

/**
 * Caption treatments on the real engine (CanvasKit captions, napi frames): the plates are
 * drawn where the paint says. Set RENDER_STILLS_DIR=<folder> to also save one still per
 * treatment kind for review.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const made: string[] = [];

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
    // Across the plate's middle row the text colours show: plates are drawn before the text.
    const row = plate.rect.y + plate.rect.height / 2;
    const xs = Array.from({ length: plate.rect.width }, (_, i) => plate.rect.x + i);
    const textColoured = xs.filter((x) => isColour(pixel(frame, x, row), [0x11, 0x11, 0x11]));
    expect(textColoured.length).toBeGreaterThan(0);
  });

  it('keeps mixed-case descenders above the bottom of a box line plate', async () => {
    const { region, plate } = await paintedPlate('Typing gaps');
    const { box, data } = region;
    // The whole painted region, not just the plate: a descender may hang below it.
    let lowest = -1;
    for (let y = box.y; y < box.y + box.height; y += 1) {
      for (let x = plate.rect.x; x < plate.rect.x + plate.rect.width; x += 1) {
        const at = ((y - box.y) * box.width + (x - box.x)) * 4;
        const rgb = [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
        if (data[at + 3] === 255 && isColour(rgb, [0x11, 0x11, 0x11], 40)) lowest = y;
      }
    }
    expect(lowest).toBeGreaterThan(plate.rect.y);
    expect(lowest).toBeLessThan(plate.rect.y + plate.rect.height);
  });
});

/** `text` painted on its own with the fixture's box-line preset (mixed case), and its plate. */
async function paintedPlate(text: string) {
  const dir = join(STYLES_DIR, 'presets-fixture');
  const json = JSON.parse(await readFile(join(dir, 'captions.json'), 'utf8')) as unknown;
  const ctx = { styleId: 'presets-fixture', fontFiles: ['Anton-Regular.ttf'], designSize: SIZE };
  const set = parseCaptionPresets(json, ctx);
  const design = set.ok ? set.value.presets.get('box-line')?.design : undefined;
  if (design === undefined) throw new Error('expected the box-line preset');
  const look = captionLookFor(frameLayout(SIZE, SIZE), { ...design, uppercase: false });
  const bytes = new Uint8Array(await readFile(join(dir, 'fonts', 'Anton-Regular.ttf')));
  const fonts = await createFsFontProvider({ stylesDir: STYLES_DIR }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const painter = await createCanvasKitPainter({
    fonts: fonts.value,
    size: SIZE,
    captionFont: { family: 'Anton', weight: 400, bytes },
  });
  const unit = { words: [0], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
  const options = { ...look, maxWidth: captionTextArea(look).width };
  const layout = layoutCaptionPage(
    { lines: [[unit]], startMs: 0, endMs: 1 },
    painter.measurer,
    options,
  );
  const paint = captionPaintFor(layout, undefined, look);
  const region = painter.paintCaption(paint);
  const [plate] = paint.plates;
  if (region === undefined || plate === undefined) throw new Error('nothing painted');
  return { region, plate };
}

/** One preset per treatment kind, in a copy of the presets fixture. */
const KINDS: Record<string, Record<string, unknown>> = {
  none: { kind: 'none' },
  soft: { kind: 'soft' },
  strong: { kind: 'strong' },
  outline: { kind: 'outline' },
  'box-line': { kind: 'box', shape: 'line', color: '#FFE14D', radiusPx: 18, padX: 24, padY: 6 },
  'box-block': { kind: 'box', shape: 'block', color: '#111111', radiusPx: 24, padX: 28, padY: 10 },
};

function treatmentStyles(): Promise<string> {
  const presets: Record<string, unknown> = {};
  for (const [id, treatment] of Object.entries(KINDS)) {
    const dark = id === 'box-line' ? { color: '#111111', highlightColor: '#D7263D' } : {};
    presets[id] = { label: id, treatment, ...dark };
  }
  return fixtureWithPresets(presets, made);
}

describe.skipIf(OUT === undefined)('treatment review stills', { timeout: 120_000 }, () => {
  it.each(Object.keys(KINDS))('saves the %s still', async (id) => {
    const { frame } = await lastFrame(presetPlan(id), { stylesDir: await treatmentStyles() });
    saveStill(frame, OUT ?? '.', `treatment-${id}.png`);
  });
});
