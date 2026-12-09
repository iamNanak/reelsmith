import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CaptionTranslationSegment, EditPlan } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CaptionPaint } from '../src/domain/caption-paint.js';
import { isColour, lastFrame, pixel, rgbOf, saveStill } from './caption-render-helpers.js';
import { fixturePlan, STYLES_DIR } from './render-harness.js';

/**
 * The bilingual fixture style (test only, never shipped): the presets fixture with a
 * `translation` block, one preset per treatment and per highlight, and one whose translation
 * has its own font. Rendered on the real engine (CanvasKit captions, napi frames); the last
 * frame (667 ms) shows the first page, "NOBODY TELLS YOU THIS", with its translation under it.
 * Set RENDER_STILLS_DIR=<folder> to also save one still per preset for review.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const STYLE = 'bilingual-fixture';
const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));
const INTER = fileURLToPath(
  new URL('../assets/fonts/library/inter/Inter-Bold.ttf', import.meta.url),
);
const SPANISH = [
  { startWord: 0, endWord: 3, text: 'Nadie te dice esto' },
  { startWord: 4, endWord: 7, text: 'sobre llevar una tienda.' },
];
const TRANSLATION_COLOUR: Record<string, string> = {
  'box-line': '#111111',
  'box-block': '#111111',
};

let stylesDir = '';

beforeAll(async () => {
  stylesDir = await mkdtemp(join(tmpdir(), 'reelsmith-bilingual-'));
  const dir = join(stylesDir, STYLE);
  await cp(join(STYLES_DIR, 'presets-fixture'), dir, { recursive: true });
  await cp(join(FIXTURES, 'bilingual-captions.json'), join(dir, 'captions.json'));
  await cp(INTER, join(dir, 'fonts', 'Inter-Bold.ttf'));
});

afterAll(async () => {
  await rm(stylesDir, { recursive: true, force: true });
});

function bilingualPlan(preset: string, segments: CaptionTranslationSegment[] = SPANISH): EditPlan {
  return {
    ...fixturePlan,
    style: { ...fixturePlan.style, id: STYLE },
    captions: { ...fixturePlan.captions, preset, translation: { lang: 'es', segments } },
  };
}

async function rendered(preset: string, segments?: CaptionTranslationSegment[]) {
  const result = await lastFrame(bilingualPlan(preset, segments), { stylesDir });
  if (result.paint === undefined) throw new Error('no caption painted');
  return { ...result, paint: result.paint };
}

const secondRuns = (paint: CaptionPaint) => paint.runs.filter((run) => run.fontPx !== undefined);
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

/** Pixels in the translation colour along the middle of each translation run's row. */
function secondLineInk(frame: Uint8Array, paint: CaptionPaint, colour: string): number {
  const want = rgbOf(colour);
  return secondRuns(paint).reduce((sum, run) => {
    const y = run.y + Math.round((run.fontPx ?? 0) * 0.6);
    const xs = Array.from({ length: 500 }, (_, i) => run.x + i);
    return sum + xs.filter((x) => isColour(pixel(frame, x, y), want, 8)).length;
  }, 0);
}

const PRESETS = [
  'none',
  'soft',
  'strong',
  'outline',
  'box-line',
  'box-block',
  'highlight-box',
  'karaoke',
  'pop',
  'keyword-colour',
  'keyword-pill',
  'reveal',
  'own-font',
];

describe('bilingual captions on the real engine', { timeout: 120_000 }, () => {
  it.each(PRESETS)('%s: draws the translation static, at its size, in its colour', async (id) => {
    const { frame, paint, report } = await rendered(id);
    const colour = TRANSLATION_COLOUR[id] ?? '#9BE7FF';
    const second = secondRuns(paint);
    const text = second.map((run) => run.text).join(' ');
    expect(text).toBe(id === 'own-font' ? 'NADIE TE DICE ESTO' : 'Nadie te dice esto');
    for (const run of second) {
      expect([run.color, run.fontPx, 'pop' in run, 'hidden' in run]).toEqual([
        colour,
        62,
        false,
        false,
      ]);
    }
    expect(secondLineInk(frame, paint, colour)).toBeGreaterThan(20);
    expect(codes(report.issues)).not.toContain('CAPTION_GLYPH_MISSING');
    if (OUT !== undefined) saveStill(frame, OUT, `bilingual-${id}.png`);
  });

  it('box line: a plate per main line and per translation line', async () => {
    const { paint } = await rendered('box-line');
    const mainLines = new Set(paint.runs.filter((run) => run.fontPx === undefined).map((r) => r.y));
    expect(paint.plates).toHaveLength(mainLines.size + secondRuns(paint).length);
  });

  it('box block: one plate around both blocks', async () => {
    const { paint } = await rendered('box-block');
    expect(paint.plates).toHaveLength(1);
    const [plate] = paint.plates;
    const last = secondRuns(paint).at(-1);
    expect((plate?.rect.y ?? 0) + (plate?.rect.height ?? 0)).toBeGreaterThan(last?.y ?? 0);
  });

  it('draws a Devanagari translation under Latin captions with no missing glyph (B12)', async () => {
    const hindi = [{ startWord: 0, endWord: 3, text: 'यह कोई नहीं बताता' }];
    const { frame, paint, report } = await rendered('soft', hindi);
    expect(secondRuns(paint).map((run) => run.text)).toEqual(['यह कोई नहीं बताता']);
    expect(secondLineInk(frame, paint, '#9BE7FF')).toBeGreaterThan(20);
    expect(codes(report.issues)).not.toContain('CAPTION_GLYPH_MISSING');
  });

  it('warns CAPTION_GLYPH_MISSING at captions.translation for Japanese (B14)', async () => {
    const japanese = [{ startWord: 0, endWord: 3, text: '誰も教えてくれない' }];
    const { report } = await rendered('soft', japanese);
    const glyphs = report.issues.filter((issue) => issue.code === 'CAPTION_GLYPH_MISSING');
    expect(glyphs.map((issue) => issue.path)).toEqual(['captions.translation']);
  });

  it('draws emoji in the translation with Noto Emoji (B15)', async () => {
    const emoji = [{ startWord: 0, endWord: 3, text: 'Nadie te dice esto 🔥' }];
    const { report } = await rendered('own-font', emoji);
    expect(codes(report.issues)).not.toContain('CAPTION_GLYPH_MISSING');
  });
});
