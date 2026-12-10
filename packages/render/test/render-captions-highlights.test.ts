import { rm } from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import {
  fixtureWithPresets,
  isColour,
  lastFrame,
  pixel,
  presetPlan,
  rgbOf,
  saveStill,
} from './caption-render-helpers.js';

/**
 * Caption highlights on the real engine. The fixture's first page is 'NOBODY TELLS YOU'; at
 * 30 frames (last frame 967 ms) 'TELLS' is spoken, so a page shows words before, at and after
 * it. Set RENDER_STILLS_DIR=<folder> to also save one still per highlight for review.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const MID_PAGE = { frameCount: 30 };
const made: string[] = [];

afterAll(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function colourOf(paint: CaptionPaint | undefined, text: string): string | undefined {
  return paint?.runs.find((run) => run.text === text)?.color;
}

/** How many pixels in the paint box have `hex`'s colour. */
function count(frame: Uint8Array, paint: CaptionPaint | undefined, hex: string): number {
  if (paint === undefined) return 0;
  const want = rgbOf(hex);
  const { x, y, width, height } = paint.box;
  let found = 0;
  for (let row = y; row < y + height; row += 1) {
    for (let col = x; col < x + width; col += 1) {
      if (isColour(pixel(frame, col, row), want)) found += 1;
    }
  }
  return found;
}

describe('caption highlights (real engine)', { timeout: 60_000 }, () => {
  it('karaoke: said, spoken and upcoming words each show their colour', async () => {
    // A hand emphasis on the spoken 'TELLS' keeps the page free of an auto pick ('NOBODY').
    const { frame, paint } = await lastFrame(presetPlan('karaoke-box', [1]), MID_PAGE);
    expect(['NOBODY', 'TELLS', 'YOU'].map((text) => colourOf(paint, text))).toEqual([
      '#111111',
      '#D7263D',
      '#6B5A10',
    ]);
    expect(count(frame, paint, '#D7263D')).toBeGreaterThan(100);
    expect(count(frame, paint, '#6B5A10')).toBeGreaterThan(100);
  });

  it('keyword pill: a pill behind the emphasis word while another word is spoken', async () => {
    const { frame, paint } = await lastFrame(presetPlan('keyword-pill', [2]), MID_PAGE);
    const pill = paint?.plates[0];
    if (pill === undefined) throw new Error('expected a pill');
    expect(paint?.plates).toHaveLength(1);
    expect(colourOf(paint, 'YOU')).toBe('#FFE14D');
    // Inside the pill's left padding, at its vertical centre: the pill colour, clear of glyphs
    // (the preset's soft text shadow darkens it by a few levels there).
    const probe = pixel(frame, pill.rect.x + 6, pill.rect.y + pill.rect.height / 2);
    expect(isColour(probe, rgbOf('#111111'), 16)).toBe(true);
  });

  it('captionEvents are identical across presets', async () => {
    const events = await Promise.all(
      ['two-lines', 'karaoke-box', 'keyword-pill'].map(async (preset) => {
        const { report } = await lastFrame(presetPlan(preset, [2]));
        return report.captionEvents;
      }),
    );
    expect(events[0]?.length).toBeGreaterThan(0);
    expect(events[1]).toEqual(events[0]);
    expect(events[2]).toEqual(events[0]);
  });
});

/** Highlights not in the fixture, added to a copy of it for the review stills. */
const EXTRA = {
  'hl-none': { label: 'None', highlight: { kind: 'none' } },
  'hl-box': {
    label: 'Box',
    highlightColor: '#FFFFFF',
    highlight: { kind: 'box', color: '#D7263D' },
  },
  'hl-keyword-colour': { label: 'Keyword', highlight: { kind: 'keyword', style: 'colour' } },
};

/** Still name → preset and plan emphasis ('YOU', word 2, where the mode shows emphasis). */
const STILLS: Record<string, { preset: string; emphasis?: number[] }> = {
  colour: { preset: 'two-lines' },
  none: { preset: 'hl-none', emphasis: [2] },
  box: { preset: 'hl-box' },
  karaoke: { preset: 'karaoke-box' },
  'keyword-colour': { preset: 'hl-keyword-colour', emphasis: [2] },
  'keyword-pill': { preset: 'keyword-pill', emphasis: [2] },
};

describe.skipIf(OUT === undefined)('highlight review stills', { timeout: 120_000 }, () => {
  it.each(Object.keys(STILLS))('saves the %s still', async (name) => {
    const still = STILLS[name];
    if (still === undefined) throw new Error(`unknown still ${name}`);
    const stylesDir = await fixtureWithPresets(EXTRA, made);
    const { frame } = await lastFrame(presetPlan(still.preset, still.emphasis), {
      ...MID_PAGE,
      stylesDir,
    });
    saveStill(frame, OUT ?? '.', `highlight-${name}.png`);
  });
});
