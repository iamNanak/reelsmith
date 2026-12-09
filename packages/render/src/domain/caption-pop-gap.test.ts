import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintAt,
  captionTextArea,
  type CaptionLook,
} from './caption-paint.js';
import { POP_CLEARANCE } from './caption-pop.js';
import { parseCaptionPresets } from './caption-presets.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';

/**
 * A popped word never eats the word gap: its scaled ink (outline included) keeps at least
 * POP_CLEARANCE of the gap clear of each neighbour's ink. Anton at 88 px: a space is 20.63 px,
 * TELLS 181.59 px; the long word is 400 px.
 */
const NINE_SIXTEEN = canvasSize('9:16');
const SPACE = 20.63;
const METRICS = { ascent: 103.5, capHeight: 75.6, descent: 11 };

function look(scale: number, stroke: number): CaptionLook {
  const json = {
    font: 'fonts/Anton-Regular.ttf',
    sizePx: 88,
    lineHeight: 1.15,
    color: '#FFFFFF',
    highlightColor: '#FFE14D',
    ...(stroke > 0 ? { stroke: { color: '#111111', widthPx: stroke } } : {}),
    bottomY: 1480,
    uppercase: true,
    defaultPreset: 'p',
    presets: {
      p: {
        label: 'P',
        treatment: { kind: 'strong' },
        highlight: { kind: 'pop', scale, ms: 180 },
      },
    },
  };
  const ctx = { styleId: 's', fontFiles: ['Anton-Regular.ttf'], designSize: NINE_SIXTEEN };
  const set = parseCaptionPresets(json, ctx);
  const design = set.ok ? set.value.presets.get('p')?.design : undefined;
  if (design === undefined) throw new Error(set.ok ? 'no preset' : set.error.message);
  return captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), design);
}

function unit(text: string): CaptionUnit {
  return { words: [0], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

const before = unit('NOBODY');
const LEFT_WIDTH = 254.2;
const after = unit('YOU');

/** NOBODY, the spoken word, YOU on one centred line, a space apart. */
function page(spoken: CaptionUnit, width: number, area: number): CaptionLayout {
  const widths = [LEFT_WIDTH, width, 120.1];
  const total = widths.reduce((sum, w) => sum + w, 0) + 2 * SPACE;
  let x = (area - total) / 2;
  const pieces = [before, spoken, after].map((piece, at) => {
    const placed = { unit: piece, text: piece.text, x, width: widths[at] ?? 0 };
    x += placed.width + SPACE;
    return placed;
  });
  return { fontPx: 88, metrics: METRICS, issues: [], lines: [{ width: total, pieces }] };
}

/** The ink gap on each side of the popped run at the peak, outlines included. */
function gaps(scale: number, stroke: number, width: number) {
  const popLook = look(scale, stroke);
  const spoken = unit('WORD');
  const layout = page(spoken, width, captionTextArea(popLook).width);
  const paint = captionPaintAt(layout, popLook, { unit: spoken, popScale: scale });
  const [left, right, run] = paint.runs;
  if (run?.pop === undefined || left === undefined || right === undefined) {
    throw new Error('expected NOBODY, YOU and a popped run');
  }
  const { pivotX, scale: s } = run.pop;
  const ink = stroke;
  const half = (s * width) / 2 + s * ink;
  return {
    scale: s,
    left: pivotX - half - (left.x + LEFT_WIDTH + ink),
    right: right.x - ink - (pivotX + half),
  };
}

const CASES = [1.05, 1.2].flatMap((scale) =>
  [0, 5].flatMap((stroke) => [181.59, 400].map((width) => ({ scale, stroke, width }))),
);

describe('pop keeps the word gap', () => {
  it.each(CASES)('peak $scale, stroke $stroke, a $width px word', ({ scale, stroke, width }) => {
    const found = gaps(scale, stroke, width);
    const clearance = POP_CLEARANCE * SPACE;
    expect(found.left).toBeGreaterThanOrEqual(clearance);
    expect(found.right).toBeGreaterThanOrEqual(clearance);
    expect(found.scale).toBeGreaterThanOrEqual(1);
    expect(found.scale).toBeLessThanOrEqual(scale);
  });

  it('still pops a short word without an outline', () => {
    expect(gaps(1.2, 0, 181.59).scale).toBeGreaterThan(1.12);
  });

  it('keeps the curve shape below a capped peak', () => {
    const popLook = look(1.2, 0);
    const spoken = unit('WORD');
    const layout = page(spoken, 400, captionTextArea(popLook).width);
    const at = (popScale: number) =>
      captionPaintAt(layout, popLook, { unit: spoken, popScale }).runs.at(-1)?.pop?.scale ?? 0;
    const peak = at(1.2);
    expect(peak).toBeLessThan(1.2);
    // Half way up the curve is half way up the capped growth.
    expect(at(1.1)).toBeCloseTo(1 + (peak - 1) / 2, 3);
    expect(at(1)).toBe(1);
  });
});
