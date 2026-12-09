import { rm } from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import { fixtureWithPresets, lastFrame, presetPlan, saveStill } from './caption-render-helpers.js';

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
    expect(run?.text).toBe('TELLS');
    expect(run?.pop?.scale).toBeGreaterThan(1.18);
    const line = paint?.runs.filter((other) => other.y === run?.y) ?? [];
    expect(Math.max(...line.map((other) => other.x))).toBe(run?.x);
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
