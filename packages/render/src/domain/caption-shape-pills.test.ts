import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import type { Highlight, PillShape, TranslationDesign } from './caption-axes.js';
import type { CaptionLayout } from './caption-layout.js';
import { motionKey } from './caption-motion.js';
import {
  captionLookFor,
  captionPaintAt,
  captionPaintFor,
  captionTextArea,
  DEFAULT_CAPTION_DESIGN,
  pageMarks,
  type CaptionLook,
} from './caption-paint.js';
import { markPad } from './caption-plates.js';
import { outlineBounds } from './caption-shapes.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';
import { isInsideBox } from './geometry.js';

const NINE_SIXTEEN = canvasSize('9:16');
const FRAME = frameLayout(NINE_SIXTEEN, NINE_SIXTEEN);
/** A stroked look at 100 px, emphasis words in pink when not on their shape. */
const BASE: CaptionLook = {
  ...captionLookFor(FRAME),
  fontPx: 100,
  emphasisColor: '#FF00AA',
  stroke: { color: '#000000', widthPx: 6 },
};
const PILL = { kind: 'keyword', style: 'pill', color: '#1E90FF' } as const;

function shaped(shape: PillShape, ms = 300): CaptionLook {
  const highlight: Highlight = { ...PILL, shape, ms };
  return { ...BASE, highlight };
}

function unit(text: string, at: number, emphasis = false): CaptionUnit {
  const startMs = at * 400;
  return { words: [at], text, emphasis, startMs, endMs: startMs + 300, highlightEndMs: startMs };
}

const METRICS = { ascent: 117.6, capHeight: 85.9, descent: 12.5 };
const nobody = unit('Nobody', 0);
const store = unit('store', 1, true);

/** 'Nobody' over 'store' (emphasised, said at 400 ms). */
const page: CaptionLayout = {
  fontPx: 100,
  metrics: METRICS,
  issues: [],
  lines: [
    { width: 300, pieces: [{ unit: nobody, text: 'Nobody', x: 10, width: 300 }] },
    { width: 250, pieces: [{ unit: store, text: 'store', x: 285, width: 250 }] },
  ],
};

const at = (look: CaptionLook, atMs: number | undefined, layout = page) =>
  captionPaintAt(layout, look, {
    unit: undefined,
    popScale: 1,
    ...(atMs === undefined ? {} : { atMs }),
  });

const storeRun = (paint: ReturnType<typeof at>) => paint.runs.find((run) => run.text === 'store');

describe('shaped key words', () => {
  it('shaped key word before it is said has no plate and keeps its stroke', () => {
    const paint = at(shaped('highlighter'), 300);
    expect(paint.plates).toEqual([]);
    expect(storeRun(paint)?.onPill).toBeUndefined();
    expect(storeRun(paint)?.color).toBe('#FF00AA');
    expect(paint.stroke).toEqual(BASE.stroke);
  });

  it.each(['highlighter', 'brush'] as const)(
    '%s mid-sweep: text keeps its rest colour and stroke, the covered part wiped dark',
    (shape) => {
      const run = storeRun(at(shaped(shape), 550));
      expect(run).toMatchObject({ color: '#FF00AA', wipe: { color: BASE.highlightColor } });
      expect(run).not.toHaveProperty('onPill');
      const wipe = run?.wipe ?? { share: 0, bare: false };
      expect(wipe.bare).toBe(true);
      expect(wipe.share).toBeGreaterThan(0);
      expect(wipe.share).toBeLessThan(1);
    },
  );

  it('a fully grown sweep: text on its shape, no wipe', () => {
    const run = storeRun(at(shaped('brush'), 1000));
    expect(run?.onPill).toBe(true);
    expect(run?.color).toBe(BASE.highlightColor);
    expect(run?.wipe).toBeUndefined();
  });

  it('tape fading in: text is on its strip at once, no wipe', () => {
    const run = storeRun(at(shaped('tape'), 550));
    expect(run?.onPill).toBe(true);
    expect(run?.color).toBe(BASE.highlightColor);
    expect(run?.wipe).toBeUndefined();
  });

  it('no emphasisColor: a waiting key word is in textColor, not its dark highlight colour', () => {
    const look: CaptionLook = { ...shaped('highlighter'), highlightColor: '#111111' };
    delete (look as { emphasisColor?: string }).emphasisColor;
    expect(storeRun(at(look, 300))?.color).toBe(look.textColor);
    expect(storeRun(at(look, 550))?.color).toBe(look.textColor);
  });

  it('shaped key word mid-grow has a plate with an outline', () => {
    const paint = at(shaped('highlighter'), 550);
    expect(paint.plates).toHaveLength(1);
    const [plate] = paint.plates;
    expect(plate?.outline).toHaveLength(4);
    expect(plate?.color).toBe('#1E90FF');
    // Half-way through its 300 ms on an ease-out: more than half, less than all of its width.
    const full = outlineBounds(at(shaped('highlighter'), 1000).plates[0]?.outline ?? []);
    const grown = outlineBounds(plate?.outline ?? []);
    expect(grown.width).toBeGreaterThan(full.width / 2);
    expect(grown.width).toBeLessThan(full.width);
  });

  it('a shape stays for the rest of the page and is full on a still frame', () => {
    const late = at(shaped('brush'), 5000).plates;
    expect(late).toHaveLength(1);
    expect(captionPaintFor(page, undefined, shaped('brush')).plates).toEqual(late);
  });

  it('tape fades in with its grow and is opaque once grown', () => {
    expect(at(shaped('tape'), 400).plates).toEqual([]);
    const growing = at(shaped('tape'), 450).plates[0];
    expect(growing?.opacity).toBeGreaterThan(0);
    expect(growing?.opacity).toBeLessThan(1);
    expect(at(shaped('tape'), 800).plates[0]?.opacity).toBe(1);
  });

  it.each(['tape', 'highlighter', 'brush'] as const)(
    '%s on a full-width word stays inside the safe box',
    (shape) => {
      const look = shaped(shape);
      const width = captionTextArea(look).width;
      const wide = unit('Unbelievable', 0, true);
      const one: CaptionLayout = {
        ...page,
        lines: [{ width, pieces: [{ unit: wide, text: 'Unbelievable', x: 0, width }] }],
      };
      for (const atMs of [100, 200, undefined]) {
        const paint = at(look, atMs, one);
        const points = paint.plates.flatMap((plate) => plate.outline ?? []);
        expect(points.length).toBeGreaterThan(0);
        const bounds = outlineBounds(points);
        expect(isInsideBox(bounds, look.safeBox)).toBe(true);
        expect(isInsideBox(bounds, paint.box)).toBe(true);
      }
    },
  );

  it('two-line page: each piece of a split key word gets its own shape', () => {
    const long = unit('Supercalifragilistic', 0, true);
    const split: CaptionLayout = {
      ...page,
      lines: [
        { width: 370, pieces: [{ unit: long, text: 'Supercali', x: 0, width: 370 }] },
        { width: 400, pieces: [{ unit: long, text: 'fragilistic', x: 0, width: 400 }] },
      ],
    };
    const plates = at(shaped('brush'), 1000, split).plates;
    expect(plates).toHaveLength(2);
    const [top, bottom] = plates.map((plate) => outlineBounds(plate.outline ?? []));
    expect((top?.y ?? 0) + (top?.height ?? 0)).toBeLessThan(bottom?.y ?? 0);
  });

  it('translation line never gets a shape', () => {
    const translation: TranslationDesign = {
      ...{ sizePx: 62, lineHeight: 1.2, gapPx: 12, maxLines: 2 },
      ...{ color: '#FFE14D', uppercase: false },
    };
    const design = { ...DEFAULT_CAPTION_DESIGN, translation };
    const look = { ...captionLookFor(FRAME, design), highlight: shaped('tape').highlight };
    const lines = [{ text: 'store', x: 100, width: 300 }];
    const metrics = { ascent: 62, capHeight: 43, descent: 12 };
    const layout = { ...page, translation: { fontPx: 62, metrics, tooLong: false, lines } };
    const plates = at(look, 1000, layout).plates;
    expect(plates).toHaveLength(1);
    const translationTop = Math.min(
      ...at(look, 1000, layout)
        .runs.filter((run) => run.fontPx !== undefined)
        .map((run) => run.y),
    );
    expect(outlineBounds(plates[0]?.outline ?? []).y).toBeLessThan(translationTop);
  });

  it('no shape → plates deep-equal to the plain pill on every frame', () => {
    const look = { ...BASE, highlight: PILL };
    const pill = { rect: { x: 415, y: 1375, width: 274, height: 112 }, radiusPx: 20 };
    for (const atMs of [0, 300, 450, undefined]) {
      expect(at(look, atMs).plates).toStrictEqual([{ ...pill, color: '#1E90FF' }]);
      expect(storeRun(at(look, atMs))?.onPill).toBe(true);
    }
    expect(markPad(look)).toStrictEqual({ padX: 12, padY: 7, radiusPx: 20 });
  });

  it('reserves round(0.1 em) of slack above and below, and tape a 0.2 em side pad', () => {
    expect(markPad(shaped('highlighter'))).toEqual({
      padX: 12,
      padY: 17,
      radiusPx: 20,
      slackPx: 10,
    });
    expect(markPad(shaped('tape'))).toMatchObject({ padX: 20, padY: 17, slackPx: 10 });
    // The text area keeps the slack inside the safe box on both sides too.
    expect(captionTextArea(shaped('tape')).x).toBe(BASE.safeBox.x + 30);
  });

  it('the repaint key changes while a shape grows and holds before and after', () => {
    const look = shaped('highlighter');
    const key = (atMs: number) =>
      motionKey(look.highlight, pageMarks(page, look, { unit: undefined, popScale: 1, atMs }), {
        atMs,
      });
    expect(key(100)).toBe(key(300));
    expect(key(450)).not.toBe(key(300));
    expect(key(500)).not.toBe(key(450));
    expect(key(800)).toBe(key(2000));
  });

  it('Devanagari key word with brush: rows come from font metrics, not the Latin ones', () => {
    // No Devanagari font is loaded in unit tests, so this uses hand-set metrics shaped like a
    // Devanagari face: a tall ascent (headline and vowel signs) and a deep descent.
    const tall = { ascent: 125, capHeight: 80, descent: 35 };
    const word = unit('नमस्ते', 0, true);
    const hindi: CaptionLayout = {
      ...page,
      metrics: tall,
      lines: [{ width: 320, pieces: [{ unit: word, text: 'नमस्ते', x: 0, width: 320 }] }],
    };
    const look = shaped('brush');
    const paint = at(look, 1000, hindi);
    const bounds = outlineBounds(paint.plates.flatMap((plate) => plate.outline ?? []));
    const rowsOf = (m: typeof tall) =>
      outlineBounds(
        at(look, 1000, { ...hindi, metrics: m }).plates.flatMap((plate) => plate.outline ?? []),
      );
    const latin = rowsOf(METRICS);
    expect(bounds.height).toBeGreaterThan(latin.height);
    expect(isInsideBox(bounds, paint.box)).toBe(true);
    expect(isInsideBox(bounds, look.safeBox)).toBe(true);
  });
});
