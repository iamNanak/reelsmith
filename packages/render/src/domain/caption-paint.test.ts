import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import { canvasSize } from '@reelsmith/schema';
import { maxLinesOf } from './caption-axes.js';
import {
  captionLookFor,
  captionPaintFor,
  captionTextArea,
  DEFAULT_CAPTION_DESIGN,
} from './caption-paint.js';
import { parseCaptionPresets } from './caption-presets.js';
import { isInsideBox } from './geometry.js';
import { frameLayout, scaled } from './frame-layout.js';
import type { CaptionUnit } from './caption-units.js';

const NINE_SIXTEEN = canvasSize('9:16');
const DEFAULT_CAPTION_LOOK = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));

function unit(text: string, emphasis = false): CaptionUnit {
  return { words: [0], text, emphasis, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

const nobody = unit('Nobody');
const tells = unit('tells');
const store = unit('store', true);

/**
 * Anton (Mural's caption font) as CanvasKit lays it out: ascent 1.1763 em, OS/2 cap height
 * 1760/2048 em, descenders 0.125 em (see canvaskit-text.adapter.test.ts).
 */
const ANTON = { ascent: 1.17627, capHeight: 1760 / 2048, descent: 0.125 };
function antonAt(fontPx: number) {
  return {
    ascent: ANTON.ascent * fontPx,
    capHeight: ANTON.capHeight * fontPx,
    descent: ANTON.descent * fontPx,
  };
}

const layout: CaptionLayout = {
  fontPx: 100,
  metrics: antonAt(100),
  issues: [],
  lines: [
    {
      width: 500,
      pieces: [
        { unit: nobody, text: 'Nobody', x: 10.4, width: 300 },
        { unit: tells, text: 'tells', x: 340, width: 200 },
      ],
    },
    { width: 250, pieces: [{ unit: store, text: 'store', x: 285, width: 250 }] },
  ],
};

describe('captionPaintFor', () => {
  it('stacks lines up from the bottom edge, inside the safe box', () => {
    const paint = captionPaintFor(layout, undefined, DEFAULT_CAPTION_LOOK);
    // Line height 130 px; two lines end at y 1480, so they start at 1220 and 1350.
    expect(paint.runs.map((run) => [run.text, run.x, run.y])).toEqual([
      ['Nobody', 140, 1220],
      ['tells', 470, 1220],
      ['store', 415, 1350],
    ]);
    expect(paint.box).toEqual({ x: 106, y: 1196, width: 868, height: 308 });
    expect(paint.fontPx).toBe(100);
  });

  it('colours the highlighted unit (by identity) and emphasised units', () => {
    const paint = captionPaintFor(layout, tells, DEFAULT_CAPTION_LOOK);
    expect(paint.runs.map((run) => run.color)).toEqual(['#FFFFFF', '#FFD600', '#FFD600']);
  });

  it('keeps the box inside a 1080 × 1920 frame', () => {
    const { box } = captionPaintFor(layout, undefined, DEFAULT_CAPTION_LOOK);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1080);
    expect(box.y + box.height).toBeLessThanOrEqual(1536);
  });

  it('colours emphasised units with emphasisColor when the look has one', () => {
    const look = { ...DEFAULT_CAPTION_LOOK, emphasisColor: '#FF00AA' };
    const paint = captionPaintFor(layout, tells, look);
    expect(paint.runs.map((run) => run.color)).toEqual(['#FFFFFF', '#FFD600', '#FF00AA']);
    // The spoken word wins over emphasis.
    expect(captionPaintFor(layout, store, look).runs.map((run) => run.color)).toEqual([
      '#FFFFFF',
      '#FFFFFF',
      '#FFD600',
    ]);
  });

  it('passes the stroke on, and leaves it out for the default look', () => {
    const stroke = { color: '#000000', widthPx: 6 };
    expect(captionPaintFor(layout, undefined, { ...DEFAULT_CAPTION_LOOK, stroke }).stroke).toEqual(
      stroke,
    );
    expect('stroke' in captionPaintFor(layout, undefined, DEFAULT_CAPTION_LOOK)).toBe(false);
  });
});

describe('caption axes', () => {
  it('captionLookFor carries the default axes', () => {
    const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));
    expect(look.lines).toEqual({ kind: 'lines', max: 2, chars: 18 });
    expect(look.treatment.kind).toBe('soft');
    expect(look.highlight.kind).toBe('colour');
  });

  it('captionLookFor copies non-default lines and highlight from the design', () => {
    const highlight = { kind: 'pop', scale: 1.15, ms: 180 } as const;
    const design = { ...DEFAULT_CAPTION_DESIGN, lines: { kind: 'word' }, highlight } as const;
    const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), design);
    expect(look.lines).toEqual({ kind: 'word' });
    expect(look.highlight).toEqual(highlight);
  });

  it('box treatment sizes scale with the canvas', () => {
    const wide = frameLayout(canvasSize('16:9'), NINE_SIXTEEN);
    const treatment = {
      kind: 'box',
      shape: 'line',
      color: '#FFE14D',
      radiusPx: 18,
      padX: 24,
      padY: 6,
    } as const;
    const look = captionLookFor(wide, { ...DEFAULT_CAPTION_DESIGN, treatment });
    expect(look.treatment).toEqual({
      ...treatment,
      radiusPx: scaled(wide, 18),
      padX: scaled(wide, 24),
      padY: scaled(wide, 6),
    });
  });

  it('maxLinesOf reads the line rule', () => {
    expect(maxLinesOf({ kind: 'word' })).toBe(1);
    expect(maxLinesOf({ kind: 'lines', max: 1, chars: 18 })).toBe(1);
    expect(maxLinesOf({ kind: 'lines', max: 2, chars: 18 })).toBe(2);
  });
});

/** styles/mural/captions.json (domain tests do no file I/O), with one preset per treatment. */
const MURAL = {
  font: 'fonts/Anton-Regular.ttf',
  sizePx: 88,
  lineHeight: 1.15,
  color: '#FFFFFF',
  highlightColor: '#FFE14D',
  stroke: { color: '#111111', widthPx: 5 },
  bottomY: 1480,
  uppercase: true,
};
const BOX = { kind: 'box', color: '#FFE14D', radiusPx: 18, padX: 24, padY: 6 };

function muralLook(treatment?: Record<string, unknown>, canvas: '9:16' | '16:9' = '9:16') {
  const json = treatment === undefined ? MURAL : { ...MURAL, defaultPreset: 't' };
  const presets = treatment === undefined ? {} : { presets: { t: { label: 'T', treatment } } };
  const ctx = { styleId: 'mural', fontFiles: ['Anton-Regular.ttf'], designSize: NINE_SIXTEEN };
  const set = parseCaptionPresets({ ...json, ...presets }, ctx);
  const design = set.ok ? set.value.presets.get(set.value.defaultId)?.design : undefined;
  if (design === undefined) throw new Error('expected a design');
  return captionLookFor(frameLayout(canvasSize(canvas), NINE_SIXTEEN), design);
}

describe('caption treatments', () => {
  it("soft keeps today's paint", () => {
    const paint = captionPaintFor(layout, tells, muralLook());
    // Values from 9c2941f, before treatments existed.
    expect(paint.box).toEqual({ x: 101, y: 1221, width: 878, height: 288 });
    expect(paint.fontPx).toBe(100);
    expect(paint.runs).toEqual([
      { text: 'Nobody', x: 140, y: 1250, color: '#FFFFFF' },
      { text: 'tells', x: 470, y: 1250, color: '#FFE14D' },
      { text: 'store', x: 415, y: 1365, color: '#FFE14D' },
    ]);
    expect(paint.stroke).toEqual({ color: '#111111', widthPx: 5 });
    expect(paint.shadow).toBe('soft');
    expect(paint.plates).toEqual([]);
  });

  it('strong widens the box by the strong pad', () => {
    const paint = captionPaintFor(layout, tells, muralLook({ kind: 'strong' }));
    expect(paint.box).toEqual({ x: 101 - 16, y: 1221 - 16, width: 878 + 32, height: 288 + 32 });
    expect(paint.shadow).toBe('strong');
    expect(paint.stroke).toEqual({ color: '#111111', widthPx: 5 });
  });

  it('outline has stroke and shadow none', () => {
    const paint = captionPaintFor(layout, tells, muralLook({ kind: 'outline' }));
    expect(paint.stroke).toEqual({ color: '#111111', widthPx: 5 });
    expect(paint.shadow).toBe('none');
    expect(captionPaintFor(layout, tells, muralLook({ kind: 'none' })).shadow).toBe('none');
  });

  it('box draws no stroke and no shadow, and narrows the text area by padX', () => {
    const look = muralLook({ ...BOX, shape: 'line' });
    const paint = captionPaintFor(layout, tells, look);
    expect('stroke' in paint).toBe(false);
    expect(paint.shadow).toBe('none');
    expect(captionTextArea(look)).toEqual({ x: 130 + 24, width: 820 - 48 });
    expect(captionTextArea(muralLook())).toEqual({ x: 130, width: 820 });
    // Runs are placed from the narrowed area's left edge.
    expect(paint.runs.map((run) => run.x)).toEqual([164, 494, 439]);
  });

  it('line plates, one per line, equal heights for Latin and Devanagari lines', () => {
    const hindi = unit('नमस्ते');
    const mixed: CaptionLayout = {
      ...layout,
      lines: [
        layout.lines[0] ?? { width: 0, pieces: [] },
        {
          width: 280,
          pieces: [{ unit: hindi, text: 'नमस्ते', x: 270, width: 280 }],
        },
      ],
    };
    const { plates } = captionPaintFor(mixed, tells, muralLook({ ...BOX, shape: 'line' }));
    // Line tops 1250 and 1365 (line height 115); baselines 117.6 below them. A plate runs from
    // padY above the cap height to padY below the descent: 1275.7–1386.1 and 1390.7–1501.1.
    expect(plates).toEqual([
      { rect: { x: 140, y: 1276, width: 548, height: 110 }, radiusPx: 18, color: '#FFE14D' },
      { rect: { x: 400, y: 1391, width: 328, height: 110 }, radiusPx: 18, color: '#FFE14D' },
    ]);
  });

  it('block plate covers every line', () => {
    const { plates, box } = captionPaintFor(layout, tells, muralLook({ ...BOX, shape: 'block' }));
    expect(plates).toEqual([
      // The first line's top (1276) to the last line's bottom (1501).
      { rect: { x: 140, y: 1276, width: 548, height: 225 }, radiusPx: 18, color: '#FFE14D' },
    ]);
    const [plate] = plates;
    expect(plate && isInsideBox(plate.rect, box)).toBe(true);
  });

  it('line plates with the largest allowed padY do not overlap (Mural sizes)', () => {
    const look = muralLook({ ...BOX, shape: 'line', padY: 6 });
    const line = (unit: CaptionUnit) => ({
      width: 400,
      pieces: [{ unit, text: unit.text, x: 200, width: 400 }],
    });
    const mural: CaptionLayout = {
      fontPx: 88,
      metrics: antonAt(88),
      issues: [],
      lines: [line(nobody), line(store)],
    };
    const [first, second] = captionPaintFor(mural, undefined, look).plates;
    if (first === undefined || second === undefined) throw new Error('expected two plates');
    expect(first.rect.y + first.rect.height).toBeLessThanOrEqual(second.rect.y);
  });

  it('the paint box holds every plate', () => {
    const deep = { ...layout, metrics: { ascent: 117.6, capHeight: 85.9, descent: 90 } };
    const { plates, box } = captionPaintFor(deep, tells, muralLook({ ...BOX, shape: 'line' }));
    expect(plates.every((plate) => isInsideBox(plate.rect, box))).toBe(true);
  });

  it('plate box is clamped to the frame on 16:9', () => {
    const wide = muralLook({ ...BOX, shape: 'block' }, '16:9');
    // Captions moved to the top of the frame (off a face): the pad would reach above y 0.
    const high = { ...wide, bottomY: 2 * Math.round(100 * wide.lineHeight) + 4 };
    const { box } = captionPaintFor(layout, tells, high);
    expect(isInsideBox(box, { x: 0, y: 0, width: 1920, height: 1080 })).toBe(true);
    expect(box.y).toBe(0);
  });
});
