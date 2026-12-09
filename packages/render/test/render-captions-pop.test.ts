import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import {
  fixtureWithPresets,
  lastFrame,
  presetPlan,
  saveStill,
  SIZE,
} from './caption-render-helpers.js';
import { STYLES_DIR } from './render-harness.js';

/**
 * The pop highlight on the real engine (30 fps). 'NOBODY' is first shown at 400 ms; a 180 ms
 * pop peaks 63 ms later, so frame 14 (467 ms) is the frame nearest its peak. 'TELLS' (800–1050
 * ms) ends the first line of a 12-character page; with a 300 ms pop, cut to its 250 ms, frame 27
 * (900 ms) is the nearest to its peak. Set RENDER_STILLS_DIR=<folder> to save review stills.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const WORD_PEAK = { frameCount: 15 };
const LINE_END_PEAK = { frameCount: 28 };
const made: string[] = [];

afterAll(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A two-line pop preset at the largest scale, added to a copy of the fixture. */
const TWO_LINE_POP = {
  'two-line-pop': {
    label: 'Two-line pop',
    lines: { max: 2, chars: 12 },
    highlight: { kind: 'pop', scale: 1.2, ms: 300 },
  },
};

function popped(paint: CaptionPaint | undefined) {
  return paint?.runs.find((run) => run.pop !== undefined);
}

/**
 * The clear columns between the popped word's ink and the ink to its left, outlines included,
 * across the line's capitals: the paint repainted on its own without its blurred shadow.
 */
async function clearColumnsLeftOf(paint: CaptionPaint): Promise<number> {
  const bytes = new Uint8Array(
    await readFile(join(STYLES_DIR, 'presets-fixture', 'fonts', 'Anton-Regular.ttf')),
  );
  const fonts = await createFsFontProvider({ stylesDir: STYLES_DIR }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const painter = await createCanvasKitPainter({
    fonts: fonts.value,
    size: SIZE,
    captionFont: { family: 'Anton', weight: 400, bytes },
  });
  const region = painter.paintCaption({ ...paint, shadow: 'none' });
  const run = popped(paint);
  if (region === undefined || run?.pop === undefined) throw new Error('nothing popped');
  const { box, data } = region;
  const { pivotX, pivotY } = run.pop;
  const inkAt = (x: number) => {
    for (let y = Math.round(pivotY) - 25; y <= Math.round(pivotY) + 25; y += 1) {
      if ((data[((y - box.y) * box.width + (x - box.x)) * 4 + 3] ?? 0) > 0) return true;
    }
    return false;
  };
  let x = Math.round(pivotX);
  while (inkAt(x)) x -= 1; // through the popped word's left edge
  let clear = 0;
  while (!inkAt(x)) {
    clear += 1;
    x -= 1;
  }
  return clear;
}

describe('pop highlight (real engine)', { timeout: 60_000 }, () => {
  it('scales the spoken word near the peak and keeps the box', async () => {
    const { paint } = await lastFrame(presetPlan('word-pop'), WORD_PEAK);
    const run = popped(paint);
    expect(run?.text).toBe('NOBODY');
    expect(run?.color).toBe('#FFE14D');
    expect(run?.pop?.scale).toBeGreaterThan(1.14);
    const after = await lastFrame(presetPlan('word-pop'), { frameCount: 21 });
    expect(popped(after.paint)?.pop?.scale).toBe(1);
    expect(after.paint?.box).toEqual(paint?.box);
  });

  it('draws the popped word last, at a line end', async () => {
    const stylesDir = await fixtureWithPresets(TWO_LINE_POP, made);
    const { paint } = await lastFrame(presetPlan('two-line-pop'), { ...LINE_END_PEAK, stylesDir });
    const run = paint?.runs.at(-1);
    if (paint === undefined || run?.pop === undefined) throw new Error('nothing popped');
    expect(run.text).toBe('TELLS');
    const line = paint.runs.filter((other) => other.y === run.y);
    expect(Math.max(...line.map((other) => other.x))).toBe(run.x);
    // Capped below the 1.2 peak by the gap to NOBODY (outlined), but still popping.
    expect(run.pop.scale).toBeGreaterThan(1.02);
    expect(run.pop.scale).toBeLessThan(1.2);
    // At least a quarter of the 20.6 px space stays clear of ink between the words.
    const clear = await clearColumnsLeftOf(paint);
    expect(clear).toBeGreaterThanOrEqual(5);
  });
});

describe.skipIf(OUT === undefined)('pop review stills', { timeout: 120_000 }, () => {
  it('saves the word-pop still at its peak', async () => {
    const { frame } = await lastFrame(presetPlan('word-pop'), WORD_PEAK);
    saveStill(frame, OUT ?? '.', 'pop-word-peak.png');
  });

  it('saves the two-line pop still with the popped word at a line end', async () => {
    const stylesDir = await fixtureWithPresets(TWO_LINE_POP, made);
    const { frame } = await lastFrame(presetPlan('two-line-pop'), { ...LINE_END_PEAK, stylesDir });
    saveStill(frame, OUT ?? '.', 'pop-two-line-end-peak.png');
  });
});
