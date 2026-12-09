import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { Highlight, TranslationDesign, Treatment } from './caption-axes.js';
import type { CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintAt,
  DEFAULT_CAPTION_DESIGN,
  type CaptionLook,
  type CaptionPaint,
} from './caption-paint.js';
import { padRect, plateRows } from './caption-plates.js';
import type { TranslationLayout } from './caption-translation-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';

/**
 * The translated second line under every treatment and highlight (B17, B18): plates per
 * translation line or one around both blocks; never highlighted, never popped.
 */
const NINE_SIXTEEN = canvasSize('9:16');
const TRANSLATION: TranslationDesign = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFE14D',
  uppercase: false,
};
const layout = frameLayout(NINE_SIXTEEN, NINE_SIXTEEN);

function lookWith(treatment: Treatment, highlight: Highlight = { kind: 'colour' }): CaptionLook {
  const design = { ...DEFAULT_CAPTION_DESIGN, treatment, highlight, translation: TRANSLATION };
  return captionLookFor(layout, design);
}

function unit(word: number, text: string): CaptionUnit {
  const startMs = word * 300;
  return {
    words: [word],
    text,
    emphasis: word === 1,
    startMs,
    endMs: startMs + 300,
    highlightEndMs: startMs + 300,
  };
}
const nobody = unit(0, 'Nobody');
const tells = unit(1, 'tells');

const SECOND_METRICS = { ascent: 62, capHeight: 44, descent: 13 };

function second(widths: readonly number[]): TranslationLayout {
  return {
    fontPx: 62,
    metrics: SECOND_METRICS,
    tooLong: false,
    lines: widths.map((width, at) => ({ text: `line ${String(at)}`, x: (800 - width) / 2, width })),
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
          { unit: nobody, text: 'Nobody', x: 150, width: 300 },
          { unit: tells, text: 'tells', x: 480, width: 170 },
        ],
      },
    ],
  };
  return translation === undefined ? main : { ...main, translation };
}

const secondRuns = (paint: CaptionPaint) => paint.runs.filter((run) => run.fontPx !== undefined);
const BOX = { color: '#111111', radiusPx: 18, padX: 24, padY: 6 } as const;

describe('box treatment plates with a translation (B17)', () => {
  it('shape line: one plate per translation line, same colour and padding', () => {
    const look = lookWith({ kind: 'box', shape: 'line', ...BOX });
    const paint = captionPaintAt(page(second([300, 500])), look, { unit: nobody, popScale: 1 });
    const runs = secondRuns(paint);
    expect(paint.plates).toHaveLength(3);
    const expected = runs.map((run, at) => ({
      rect: padRect(
        { x: run.x, width: [300, 500][at] ?? 0 },
        plateRows(run, SECOND_METRICS, BOX.padY),
        BOX.padX,
      ),
      radiusPx: BOX.radiusPx,
      color: BOX.color,
    }));
    expect(paint.plates.slice(1)).toEqual(expected);
    // Every translation plate sits below the main line's plate.
    const [main] = paint.plates;
    for (const plate of paint.plates.slice(1)) {
      expect(plate.rect.y).toBeGreaterThan((main?.rect.y ?? 0) + (main?.rect.height ?? 0) - 1);
    }
  });

  it('shape block: one plate around both blocks', () => {
    const look = lookWith({ kind: 'box', shape: 'block', ...BOX });
    const withSecond = captionPaintAt(page(second([300, 700])), look, {
      unit: nobody,
      popScale: 1,
    });
    const alone = captionPaintAt(page(), look, { unit: nobody, popScale: 1 });
    expect(withSecond.plates).toHaveLength(1);
    const [plate] = withSecond.plates;
    const [mainPlate] = alone.plates;
    const runs = secondRuns(withSecond);
    const last = runs.at(-1);
    if (plate === undefined || mainPlate === undefined || last === undefined) {
      throw new Error('expected plates and runs');
    }
    expect(plate.rect.y).toBe(mainPlate.rect.y);
    expect(plate.rect.y + plate.rect.height).toBe(plateRows(last, SECOND_METRICS, BOX.padY).bottom);
    // As wide as the widest line (the 700 px translation line) plus padding.
    expect(plate.rect.width).toBe(700 + 2 * BOX.padX);
    expect(plate.color).toBe(BOX.color);
  });

  it('a page without a segment keeps just the main plates', () => {
    const look = lookWith({ kind: 'box', shape: 'line', ...BOX });
    expect(captionPaintAt(page(), look, { unit: nobody, popScale: 1 }).plates).toHaveLength(1);
  });

  it('puts the translation plates inside the paint box', () => {
    const look = lookWith({ kind: 'box', shape: 'line', ...BOX });
    const paint = captionPaintAt(page(second([300, 500])), look, { unit: nobody, popScale: 1 });
    for (const { rect } of paint.plates) {
      expect(rect.y + rect.height).toBeLessThanOrEqual(paint.box.y + paint.box.height);
      expect(rect.x).toBeGreaterThanOrEqual(paint.box.x);
    }
  });
});

describe('text treatments with a translation (B17)', () => {
  it.each(['none', 'soft', 'strong', 'outline'] as const)(
    '%s: the second line gets the same shadow and stroke as the main line',
    (kind) => {
      const look = { ...lookWith({ kind }), stroke: { color: '#000000', widthPx: 5 } };
      const paint = captionPaintAt(page(second([300])), look, { unit: nobody, popScale: 1 });
      // One paint-wide shadow and stroke: the painter applies them to every run alike.
      const plain = captionPaintAt(page(), look, { unit: nobody, popScale: 1 });
      expect(paint.shadow).toBe(plain.shadow);
      expect(paint.stroke).toEqual(plain.stroke);
      expect(paint.plates).toEqual([]);
      expect(secondRuns(paint)).toHaveLength(1);
    },
  );
});

const HIGHLIGHTS: readonly Highlight[] = [
  { kind: 'none' },
  { kind: 'colour' },
  { kind: 'box', color: '#D7263D' },
  { kind: 'karaoke', upcomingColor: '#6B5A10' },
  { kind: 'pop', scale: 1.15, ms: 180 },
  { kind: 'keyword', style: 'colour' },
  { kind: 'keyword', style: 'pill', color: '#111111' },
  { kind: 'reveal' },
];

describe('highlights leave the translation static (B18, R6)', () => {
  it.each(HIGHLIGHTS.map((highlight) => [highlight.kind, highlight] as const))(
    '%s',
    (_kind, highlight) => {
      const look = lookWith({ kind: 'soft' }, highlight);
      const moments = [
        { unit: undefined, popScale: 1, atMs: 0 },
        { unit: nobody, popScale: 1.15, atMs: 0 },
        { unit: tells, popScale: 1.1, atMs: 300 },
      ];
      const seconds = moments.map((moment) =>
        secondRuns(captionPaintAt(page(second([300])), look, moment)),
      );
      for (const runs of seconds) {
        expect(runs).toEqual(seconds[0]);
        expect(runs.map((run) => [run.color, 'pop' in run, 'hidden' in run])).toEqual([
          ['#FFE14D', false, false],
        ]);
      }
    },
  );

  it('pills never go behind the translation', () => {
    const look = lookWith({ kind: 'soft' }, { kind: 'box', color: '#D7263D' });
    const paint = captionPaintAt(page(second([300])), look, { unit: tells, popScale: 1 });
    const [runTop] = secondRuns(paint).map((run) => run.y);
    expect(paint.plates).toHaveLength(1);
    expect((paint.plates[0]?.rect.y ?? 0) + (paint.plates[0]?.rect.height ?? 0)).toBeLessThan(
      runTop ?? 0,
    );
  });

  it('pop reserves room around the main rows only: the same reserve with or without a segment', () => {
    const pop = lookWith({ kind: 'soft' }, { kind: 'pop', scale: 1.15, ms: 180 });
    const still = lookWith({ kind: 'soft' });
    const growth = (translation?: TranslationLayout) => {
      const moment = { unit: tells, popScale: 1.15 };
      const popped = captionPaintAt(page(translation), pop, moment).box;
      const plain = captionPaintAt(page(translation), still, moment).box;
      return [plain.y - popped.y, popped.height - plain.height];
    };
    expect(growth(second([300]))).toEqual(growth());
    const runs = captionPaintAt(page(second([300])), pop, { unit: tells, popScale: 1.15 }).runs;
    // Popped runs are drawn last; the translation run is among the still ones before them.
    expect(runs.at(-1)?.pop).toBeDefined();
    expect(runs.findIndex((run) => run.fontPx !== undefined)).toBeLessThan(runs.length - 1);
  });
});
