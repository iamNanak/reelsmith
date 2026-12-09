import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { TranslationDesign } from './caption-axes.js';
import type { CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintAt,
  captionPaintFor,
  DEFAULT_CAPTION_DESIGN,
} from './caption-paint.js';
import type { TranslationLayout } from './caption-translation-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout, scaled } from './frame-layout.js';
import { isInsideBox, minTranslationPx } from './geometry.js';

const NINE_SIXTEEN = canvasSize('9:16');
const TRANSLATION: TranslationDesign = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFE14D',
  uppercase: false,
};
const BILINGUAL = { ...DEFAULT_CAPTION_DESIGN, translation: TRANSLATION };
const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), BILINGUAL);
const plainLook = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));

function unit(text: string): CaptionUnit {
  return { words: [0], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
}
const nobody = unit('Nobody');
const tells = unit('tells');

function second(lines: number, fontPx = 62): TranslationLayout {
  return {
    fontPx,
    metrics: { ascent: fontPx, capHeight: fontPx * 0.7, descent: fontPx * 0.2 },
    tooLong: lines > 2,
    lines: Array.from({ length: lines }, (_, at) => ({
      text: `line ${String(at)}`,
      x: 100,
      width: 300,
    })),
  };
}

function page(translation?: TranslationLayout): CaptionLayout {
  const main = {
    fontPx: 100,
    metrics: { ascent: 100, capHeight: 70, descent: 20 },
    issues: [],
    lines: [
      {
        width: 500,
        pieces: [
          { unit: nobody, text: 'Nobody', x: 10, width: 300 },
          { unit: tells, text: 'tells', x: 340, width: 200 },
        ],
      },
    ],
  };
  return translation === undefined ? main : { ...main, translation };
}

const mainRuns = (paint: ReturnType<typeof captionPaintFor>) =>
  paint.runs.filter((run) => run.fontPx === undefined).map((run) => [run.text, run.x, run.y]);

describe('captionLookFor translation', () => {
  it('has none when the design has no translation block', () => {
    expect('translation' in plainLook).toBe(false);
  });

  it('carries the block at design size on the design canvas', () => {
    expect(look.translation).toEqual({
      fontPx: 62,
      minFontPx: 60,
      lineHeight: 1.2,
      gapPx: 12,
      maxLines: 2,
      color: '#FFE14D',
      uppercase: false,
    });
  });

  it('scales per canvas, never below the floor of that canvas', () => {
    const wide = frameLayout(canvasSize('16:9'), NINE_SIXTEEN);
    const scaledLook = captionLookFor(wide, BILINGUAL).translation;
    const floor = minTranslationPx(1080);
    expect(scaledLook?.minFontPx).toBe(floor);
    expect(scaledLook?.fontPx).toBe(Math.max(floor, scaled(wide, 62)));
    expect(scaledLook?.gapPx).toBe(scaled(wide, 12));
  });
});

describe('captionPaintAt with a translation', () => {
  // Rows of round(62 × 1.2) = 74 px; reserve 12 + 2 × 74 = 160 below the main line.
  it('puts the translation at the bottom and the main lines above it', () => {
    const paint = captionPaintFor(page(second(1)), undefined, look);
    expect(mainRuns(paint)).toEqual([
      ['Nobody', 140, 1190],
      ['tells', 470, 1190],
    ]);
    const below = paint.runs.filter((run) => run.fontPx !== undefined);
    expect(below).toEqual([{ text: 'line 0', x: 230, y: 1332, color: '#FFE14D', fontPx: 62 }]);
  });

  it('keeps the main line in place for one- and two-line translations and gaps (B5, B7)', () => {
    const one = mainRuns(captionPaintFor(page(second(1)), undefined, look));
    expect(mainRuns(captionPaintFor(page(second(2)), undefined, look))).toEqual(one);
    expect(mainRuns(captionPaintFor(page(), undefined, look))).toEqual(one);
    expect(captionPaintFor(page(), undefined, look).runs).toHaveLength(2);
  });

  it('stacks translation lines at their own size', () => {
    const below = captionPaintFor(page(second(2, 60)), undefined, look).runs.filter(
      (run) => run.fontPx !== undefined,
    );
    expect(below.map((run) => [run.y, run.fontPx])).toEqual([
      [1332, 60],
      [1404, 60],
    ]);
  });

  it('moves the main line up only for a page whose translation took extra lines', () => {
    const tall = mainRuns(captionPaintFor(page(second(3)), undefined, look));
    expect(tall[0]?.[2]).toBe(1190 - 74);
  });

  it('never highlights the translation, and shows it whole on a reveal look (R6)', () => {
    const reveal = { ...look, highlight: { kind: 'reveal' } } as const;
    for (const moment of [
      { unit: nobody, popScale: 1 },
      { unit: tells, popScale: 1, atMs: 0 },
    ]) {
      for (const l of [look, reveal]) {
        const below = captionPaintAt(page(second(1)), l, moment).runs.filter(
          (run) => run.fontPx !== undefined,
        );
        expect(below).toEqual([{ text: 'line 0', x: 230, y: 1332, color: '#FFE14D', fontPx: 62 }]);
      }
    }
  });

  it('reserves the translation rows in the paint box, whatever is lit (B28)', () => {
    const laid = page(second(2));
    const boxes = [undefined, nobody, tells].map(
      (spoken) => captionPaintFor(laid, spoken, look).box,
    );
    expect(new Set(boxes.map((box) => JSON.stringify(box))).size).toBe(1);
    const [box] = boxes;
    expect(box).toEqual({ x: 106, y: 1166, width: 868, height: 130 + 160 + 48 });
    const gapBox = captionPaintFor(page(), undefined, look).box;
    expect(gapBox).toEqual(box);
    for (const run of captionPaintFor(laid, tells, look).runs) {
      const rect = { x: run.x, y: run.y, width: 1, height: Math.round(62 * 1.2) };
      expect(box !== undefined && isInsideBox(rect, box)).toBe(true);
    }
  });

  it('leaves a look without a translation exactly as before', () => {
    const plain = captionPaintFor(page(second(1)), undefined, plainLook);
    expect(plain).toEqual(captionPaintFor(page(), undefined, plainLook));
    expect(mainRuns(plain)).toEqual([
      ['Nobody', 140, 1350],
      ['tells', 470, 1350],
    ]);
  });
});
