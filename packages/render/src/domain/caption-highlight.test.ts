import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import type { Highlight, Treatment } from './caption-axes.js';
import { captionEvents } from './caption-frame.js';
import type { CaptionLayout } from './caption-layout.js';
import { captionLookFor, captionPaintFor, type CaptionLook } from './caption-paint.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';
import { isInsideBox } from './geometry.js';

const NINE_SIXTEEN = canvasSize('9:16');
/** White text, '#FFD600' highlight, soft shadow, 1.3 line height, lines end at y 1480. */
const BASE = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));

function lookWith(highlight: Highlight, extra: Partial<CaptionLook> = {}): CaptionLook {
  return { ...BASE, ...extra, highlight };
}

let nextWord = 0;
function unit(text: string, emphasis = false): CaptionUnit {
  const at = nextWord++;
  return {
    words: [at],
    text,
    emphasis,
    startMs: at * 100,
    endMs: at * 100 + 90,
    highlightEndMs: at * 100 + 100,
  };
}

/** Anton-like metrics at 100 px: baseline 117.6 below a line top, caps 85.9, descent 12.5. */
const METRICS = { ascent: 117.6, capHeight: 85.9, descent: 12.5 };

const nobody = unit('Nobody');
const tells = unit('tells');
const you = unit('you');
const store = unit('store', true);

/** 'Nobody tells you' over 'store' (emphasised). */
const page: CaptionLayout = {
  fontPx: 100,
  metrics: METRICS,
  issues: [],
  lines: [
    {
      width: 600,
      pieces: [
        { unit: nobody, text: 'Nobody', x: 10, width: 300 },
        { unit: tells, text: 'tells', x: 340, width: 150 },
        { unit: you, text: 'you', x: 520, width: 90 },
      ],
    },
    { width: 250, pieces: [{ unit: store, text: 'store', x: 285, width: 250 }] },
  ],
};

const colours = (layout: CaptionLayout, spoken: CaptionUnit | undefined, look: CaptionLook) =>
  captionPaintFor(layout, spoken, look).runs.map((run) => run.color);

const UPCOMING = '#6B5A10';
const KARAOKE: Highlight = { kind: 'karaoke', upcomingColor: UPCOMING };
const PILL_BOX: Treatment = {
  kind: 'box',
  shape: 'line',
  color: '#111111',
  radiusPx: 18,
  padX: 24,
  padY: 6,
};

describe('caption highlights', () => {
  it('colour keeps the spoken unit in highlightColor (today)', () => {
    expect(colours(page, tells, lookWith({ kind: 'colour' }))).toEqual([
      '#FFFFFF',
      '#FFD600',
      '#FFFFFF',
      '#FFD600',
    ]);
  });

  it('none leaves the spoken word in text colour', () => {
    const look = lookWith({ kind: 'none' }, { emphasisColor: '#FF00AA' });
    expect(colours(page, tells, look)).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FF00AA']);
    expect(captionPaintFor(page, tells, look).plates).toEqual([]);
  });

  it('box puts one pill behind the spoken unit, text in highlightColor', () => {
    const paint = captionPaintFor(page, tells, lookWith({ kind: 'box', color: '#1E90FF' }));
    expect(paint.runs.map((run) => run.color)).toEqual([
      '#FFFFFF',
      '#FFD600',
      '#FFFFFF',
      '#FFD600',
    ]);
    // Engine default pill at 100 px: padX 12, padY 7, radius 20. Run 'tells' at x 470, line top
    // 1220, baseline 1337.6: caps from 1251.7, descent to 1350.1.
    expect(paint.plates).toEqual([
      { rect: { x: 458, y: 1245, width: 174, height: 112 }, radiusPx: 20, color: '#1E90FF' },
    ]);
    expect(paint.plates.every((plate) => isInsideBox(plate.rect, paint.box))).toBe(true);
  });

  it('box with no spoken unit draws no pill', () => {
    expect(
      captionPaintFor(page, undefined, lookWith({ kind: 'box', color: '#1E90FF' })).plates,
    ).toEqual([]);
  });

  it("box pills take a box treatment's pads and radius and draw after its line plates", () => {
    const look = lookWith({ kind: 'box', color: '#1E90FF' }, { treatment: PILL_BOX });
    const { plates, runs } = captionPaintFor(page, tells, look);
    // Text area narrowed by padX 24: 'tells' starts at 130 + 24 + 340.
    const run = runs[1];
    expect(run?.x).toBe(494);
    expect(plates.map((plate) => plate.color)).toEqual(['#111111', '#111111', '#1E90FF']);
    expect(plates[2]).toEqual({
      rect: { x: 494 - 24, y: 1246, width: 150 + 48, height: 1356 - 1246 },
      radiusPx: 18,
      color: '#1E90FF',
    });
  });

  it('karaoke: before → color, spoken → highlightColor, after → upcomingColor', () => {
    expect(colours(page, tells, lookWith(KARAOKE))).toEqual([
      '#FFFFFF',
      '#FFD600',
      UPCOMING,
      // Emphasis words keep emphasisColor ?? highlightColor in every mode.
      '#FFD600',
    ]);
    const plain: CaptionLayout = { ...page, lines: page.lines.slice(0, 1) };
    expect(colours(plain, nobody, lookWith(KARAOKE))).toEqual(['#FFD600', UPCOMING, UPCOMING]);
    expect(colours(plain, you, lookWith(KARAOKE))).toEqual(['#FFFFFF', '#FFFFFF', '#FFD600']);
  });

  it('karaoke on a one-unit page has no upcoming colour', () => {
    const solo = unit('Hello');
    const one: CaptionLayout = {
      ...page,
      lines: [{ width: 300, pieces: [{ unit: solo, text: 'Hello', x: 0, width: 300 }] }],
    };
    expect(colours(one, solo, lookWith(KARAOKE))).toEqual(['#FFD600']);
    // Past the last word (no spoken unit) the page reads as said, never upcoming.
    expect(colours(one, undefined, lookWith(KARAOKE))).toEqual(['#FFFFFF']);
  });

  it('karaoke restarts each page', () => {
    const come = unit('come');
    const from = unit('from');
    const next: CaptionLayout = {
      ...page,
      lines: [
        {
          width: 400,
          pieces: [
            { unit: come, text: 'come', x: 0, width: 200 },
            { unit: from, text: 'from', x: 230, width: 170 },
          ],
        },
      ],
    };
    // Page one ended with every unit said; page two starts fresh from its own first unit.
    expect(colours(next, come, lookWith(KARAOKE))).toEqual(['#FFD600', UPCOMING]);
  });

  it('karaoke colours every piece of a split word the same', () => {
    const long = unit('Supercalifragilistic');
    const split: CaptionLayout = {
      ...page,
      lines: [
        {
          width: 700,
          pieces: [
            { unit: nobody, text: 'Nobody', x: 0, width: 300 },
            { unit: long, text: 'Supercali', x: 330, width: 370 },
          ],
        },
        {
          width: 500,
          pieces: [
            { unit: long, text: 'fragilistic', x: 0, width: 400 },
            { unit: tells, text: 'tells', x: 420, width: 80 },
          ],
        },
      ],
    };
    expect(colours(split, nobody, lookWith(KARAOKE))).toEqual([
      '#FFD600',
      UPCOMING,
      UPCOMING,
      UPCOMING,
    ]);
    expect(colours(split, long, lookWith(KARAOKE))).toEqual([
      '#FFFFFF',
      '#FFD600',
      '#FFD600',
      UPCOMING,
    ]);
    expect(colours(split, tells, lookWith(KARAOKE))).toEqual([
      '#FFFFFF',
      '#FFFFFF',
      '#FFFFFF',
      '#FFD600',
    ]);
  });

  it('keyword lights emphasis words with no spoken unit', () => {
    const look = lookWith({ kind: 'keyword', style: 'colour' }, { emphasisColor: '#FF00AA' });
    const expected = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFD600'];
    expect(colours(page, tells, look)).toEqual(expected);
    expect(colours(page, store, look)).toEqual(expected);
    expect(colours(page, undefined, look)).toEqual(expected);
    expect(captionPaintFor(page, tells, look).plates).toEqual([]);
  });

  it('keyword pill puts a pill behind every emphasis word on every frame', () => {
    const look = lookWith({ kind: 'keyword', style: 'pill', color: '#1E90FF' });
    const paint = captionPaintFor(page, tells, look);
    // 'store' at x 415 on the second line (top 1350, baseline 1467.6).
    expect(paint.plates).toEqual([
      { rect: { x: 403, y: 1375, width: 274, height: 112 }, radiusPx: 20, color: '#1E90FF' },
    ]);
    expect(captionPaintFor(page, undefined, look).plates).toEqual(paint.plates);
  });

  it('keyword pill on a split word gives one pill per piece', () => {
    const long = unit('Supercalifragilistic', true);
    const split: CaptionLayout = {
      ...page,
      lines: [
        { width: 370, pieces: [{ unit: long, text: 'Supercali', x: 0, width: 370 }] },
        { width: 400, pieces: [{ unit: long, text: 'fragilistic', x: 0, width: 400 }] },
      ],
    };
    const look = lookWith({ kind: 'keyword', style: 'pill', color: '#1E90FF' });
    const paint = captionPaintFor(split, undefined, look);
    expect(paint.runs.map((run) => run.color)).toEqual(['#FFD600', '#FFD600']);
    expect(paint.plates.map((plate) => plate.rect)).toEqual([
      { x: 118, y: 1245, width: 394, height: 112 },
      { x: 118, y: 1375, width: 424, height: 112 },
    ]);
  });

  it('captionEvents are identical across presets', () => {
    // Events come from the units alone: a highlight changes paint, never timing.
    const units = [nobody, tells, you, store];
    const rate = { num: 30, den: 1 };
    const looks = [
      lookWith({ kind: 'colour' }),
      lookWith(KARAOKE),
      lookWith({ kind: 'keyword', style: 'colour' }),
    ];
    const events = looks.map((look) => {
      captionPaintFor(page, tells, look);
      return captionEvents(units, rate);
    });
    expect(events[1]).toEqual(events[0]);
    expect(events[2]).toEqual(events[0]);
  });
});
