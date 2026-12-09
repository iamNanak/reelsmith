import { canvasSize, type FrameRate } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { shownAtMs } from './caption-frame.js';
import type { CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintAt,
  captionPaintFor,
  captionTextArea,
  type CaptionLook,
} from './caption-paint.js';
import { popScaleAt, popScaleFor } from './caption-pop.js';
import { parseCaptionPresets } from './caption-presets.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';
import { frameStartMs, firstFrameAtOrAfter } from './frame-clock.js';

const NINE_SIXTEEN = canvasSize('9:16');
const POP = { kind: 'pop', scale: 1.15, ms: 180 } as const;

function unit(text: string, timing: [number, number] = [0, 1]): CaptionUnit {
  const [startMs, endMs] = timing;
  return { words: [0], text, emphasis: false, startMs, endMs, highlightEndMs: endMs };
}

describe('popScaleAt', () => {
  it('peaks at 35 %', () => {
    expect(Math.abs(popScaleAt(1.15, 63, 180) - 1.15)).toBeLessThan(0.002);
  });

  it('starts at 1', () => {
    expect(popScaleAt(1.15, 0, 180)).toBe(1);
    expect(popScaleAt(1.15, -5, 180)).toBe(1);
  });

  it('returns to 1 at the end and after', () => {
    expect(popScaleAt(1.15, 180, 180)).toBe(1);
    expect(popScaleAt(1.15, 500, 180)).toBe(1);
    expect(popScaleAt(1.15, 179, 180)).toBeLessThan(1.001);
  });

  it('rises to the peak, then falls, never past it', () => {
    const samples = Array.from({ length: 181 }, (_, ms) => popScaleAt(1.2, ms, 180));
    expect(Math.max(...samples)).toBeLessThanOrEqual(1.2);
    expect(samples[30]).toBeLessThan(samples[60] ?? 0);
    expect(samples[150]).toBeLessThan(samples[90] ?? 0);
  });
});

const RATES: Record<string, FrameRate> = {
  '24': { num: 24, den: 1 },
  '29.97': { num: 30000, den: 1001 },
  '60': { num: 60, den: 1 },
};

/** The scale on every frame from the word's first shown frame until the pop is over. */
function sampled(rate: FrameRate, word: CaptionUnit): number[] {
  const first = firstFrameAtOrAfter(rate, word.startMs);
  return Array.from({ length: 20 }, (_, i) => {
    const atMs = frameStartMs(rate, first + i);
    return popScaleFor(POP, word, { rate, atMs });
  });
}

describe('popScaleFor', () => {
  it.each(Object.keys(RATES))('pop curve has the same shape at %s fps', (name) => {
    const rate = RATES[name] ?? { num: 30, den: 1 };
    const word = unit('tells', [1013, 1600]);
    const scales = sampled(rate, word);
    const peak = Math.max(...scales);
    expect(Math.abs(peak - POP.scale)).toBeLessThan(0.03);
    const top = scales.indexOf(peak);
    const inWindow = scales.filter((scale) => scale > 1);
    // Up to the peak, then down: the last frame in the window is below the first after the peak.
    expect(inWindow.at(-1)).toBeLessThan(scales[top + 1] ?? 0);
    expect(scales[0]).toBeLessThan(peak);
    expect(scales.at(-1)).toBe(1);
  });

  it('times the pop from the first frame that shows the word', () => {
    const rate = { num: 30, den: 1 };
    const word = unit('tells', [1010, 1600]);
    const start = shownAtMs(rate, word.startMs);
    expect(start).toBe(1033);
    expect(popScaleFor(POP, word, { rate, atMs: start + 63 })).toBeCloseTo(1.15, 2);
  });

  it.each(
    ['24', '29.97', '30', '60'].flatMap((name) => [1000, 1010].map((at) => [name, at] as const)),
  )('a 120 ms unit at %s fps from %i ms is back to 1 on its last shown frame', (name, start) => {
    const rate = RATES[name] ?? { num: 30, den: 1 };
    const word = unit('you', [start, start + 120]);
    const peak = { ...POP, scale: 1.2 };
    const first = firstFrameAtOrAfter(rate, word.startMs);
    const last = firstFrameAtOrAfter(rate, word.highlightEndMs) - 1;
    const scales = Array.from({ length: last - first + 1 }, (_, i) =>
      popScaleFor(peak, word, { rate, atMs: frameStartMs(rate, first + i) }),
    );
    expect(scales.at(-1)).toBeLessThanOrEqual(1.005);
    // Still a pop: some shown frame is clearly larger (24 fps shows the word on 3 frames).
    expect(Math.max(...scales)).toBeGreaterThan(1.1);
  });

  it('a unit longer than the pop keeps the pop length', () => {
    const rate = { num: 30, den: 1 };
    const word = unit('tells', [1000, 1600]);
    expect(popScaleFor(POP, word, { rate, atMs: 1000 + 63 })).toBeCloseTo(1.15, 2);
    expect(popScaleFor(POP, word, { rate, atMs: 1000 + 180 })).toBe(1);
  });

  it('is 1 for other highlights and between words', () => {
    const rate = { num: 30, den: 1 };
    const word = unit('tells', [0, 600]);
    expect(popScaleFor({ kind: 'colour' }, word, { rate, atMs: 63 })).toBe(1);
    expect(popScaleFor(POP, undefined, { rate, atMs: 63 })).toBe(1);
  });
});

function popLook(lines: Record<string, unknown> | 'word', scale = 1.15): CaptionLook {
  const json = {
    font: 'fonts/Anton-Regular.ttf',
    sizePx: 100,
    lineHeight: 1.15,
    color: '#FFFFFF',
    highlightColor: '#FFE14D',
    bottomY: 1480,
    uppercase: true,
    defaultPreset: 'p',
    presets: {
      p: { label: 'P', lines, treatment: { kind: 'strong' }, highlight: { ...POP, scale } },
    },
  };
  const ctx = { styleId: 's', fontFiles: ['Anton-Regular.ttf'], designSize: NINE_SIXTEEN };
  const set = parseCaptionPresets(json, ctx);
  const design = set.ok ? set.value.presets.get('p')?.design : undefined;
  if (design === undefined) throw new Error(set.ok ? 'no preset' : set.error.message);
  return captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), design);
}

const METRICS = { ascent: 117.6, capHeight: 85.9, descent: 12.5 };
const left = unit('NOBODY');
const right = unit('TELLS');

/** One line filling the text area, the spoken word at its right end. */
function lineEndPage(look: CaptionLook): CaptionLayout {
  const { width } = captionTextArea(look);
  const half = Math.floor(width / 2);
  return {
    fontPx: 100,
    metrics: METRICS,
    issues: [],
    lines: [
      {
        width,
        pieces: [
          { unit: left, text: 'NOBODY', x: 0, width: half - 20 },
          { unit: right, text: 'TELLS', x: half, width: width - half },
        ],
      },
    ],
  };
}

describe('pop paint', () => {
  it('pop headroom keeps a line-end word inside safeBox', () => {
    for (const scale of [1.05, 1.15, 1.2]) {
      const look = popLook({ max: 2, chars: 18 }, scale);
      // One word as wide as the text area: nothing beside it, so it grows to the full peak.
      const { width } = captionTextArea(look);
      const piece = { unit: right, text: 'TELLS', x: 0, width };
      const solo = { ...lineEndPage(look), lines: [{ width, pieces: [piece] }] };
      const paint = captionPaintAt(solo, look, { unit: right, popScale: scale });
      const [run] = paint.runs;
      if (run?.pop === undefined) throw new Error('expected a popped run');
      expect(run.pop.scale).toBe(scale);
      const halfScaled = (width * scale) / 2;
      const { safeBox } = look;
      expect(run.pop.pivotX + halfScaled).toBeLessThanOrEqual(safeBox.x + safeBox.width);
      expect(run.pop.pivotX - halfScaled).toBeGreaterThanOrEqual(safeBox.x);
    }
  });

  it('popped run is drawn last, scaled about its centre', () => {
    const look = popLook({ max: 2, chars: 18 });
    // NOBODY is spoken: it comes first on the line but is drawn after TELLS.
    const paint = captionPaintAt(lineEndPage(look), look, { unit: left, popScale: 1.15 });
    expect(paint.runs.map((run) => run.text)).toEqual(['TELLS', 'NOBODY']);
    const [still, run] = paint.runs;
    if (run?.pop === undefined) throw new Error('expected a popped run');
    expect(run.color).toBe('#FFE14D');
    // Capped by the 20 px gap to TELLS (see caption-pop-gap.test.ts), but still a pop.
    expect(run.pop.scale).toBeGreaterThan(1);
    expect(run.pop.scale).toBeLessThan(1.15);
    expect(run.pop.pivotY).toBeCloseTo(run.y + METRICS.ascent - METRICS.capHeight / 2);
    expect(still?.pop).toBeUndefined();
  });

  it('keeps the paint box and the text area whatever the scale', () => {
    const look = popLook('word');
    const page = lineEndPage(look);
    const still = captionPaintFor(page, undefined, look);
    const popped = captionPaintAt(page, look, { unit: right, popScale: 1.15 });
    expect(popped.box).toEqual(still.box);
    // The box reserves the popped glyphs above the line, up to the scaled ascent.
    const top = 1480 - Math.round(100 * look.lineHeight);
    const pivot = top + METRICS.ascent - METRICS.capHeight / 2;
    expect(still.box.y).toBeLessThanOrEqual(
      pivot - 1.15 * (METRICS.ascent - METRICS.capHeight / 2),
    );
  });

  it('leaves colour presets unchanged', () => {
    const look = { ...popLook({ max: 2, chars: 18 }), highlight: { kind: 'colour' } as const };
    const page = lineEndPage(look);
    expect(captionPaintAt(page, look, { unit: right, popScale: 1.15 })).toEqual(
      captionPaintFor(page, right, look),
    );
    expect(captionPaintFor(page, right, look).runs.some((run) => 'pop' in run)).toBe(false);
  });
});
