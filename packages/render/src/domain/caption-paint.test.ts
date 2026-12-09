import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import { canvasSize } from '@reelsmith/schema';
import { maxLinesOf } from './caption-axes.js';
import { captionLookFor, captionPaintFor, DEFAULT_CAPTION_DESIGN } from './caption-paint.js';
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

const layout: CaptionLayout = {
  fontPx: 100,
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
