import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import { captionBandFor } from './caption-band.js';
import { captionBoxFor } from './caption-box.js';
import { captionLineFits, layoutCaptionPage, type CaptionLayout } from './caption-layout.js';
import { buildCaptionPages } from './caption-pages.js';
import { captionLookFor, captionPaintAt, type CaptionLook } from './caption-paint.js';
import { POP_CLEARANCE } from './caption-pop.js';
import { parseCaptionPresets } from './caption-presets.js';
import { captionLayoutOptions } from './caption-spacing.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';
import { graphemeCount } from './scripts.js';

/**
 * Pop spacing `keep` (or absent) is today's output, byte for byte: layout, every paint, the
 * caption box and the band. Hashes recorded on the code before `spacing` existed (766a5e1).
 */
const NINE_SIXTEEN = canvasSize('9:16');
const ctx = { styleId: 's', fontFiles: ['Anton-Regular.ttf'], designSize: NINE_SIXTEEN };

/** Fake: a grapheme is 0.55 em, a space 0.25 em. */
const measurer: TextMeasurer = {
  measure: (text, fontPx) => {
    const spaces = text.split(' ').length - 1;
    return (graphemeCount(text) - spaces) * fontPx * 0.55 + spaces * fontPx * 0.25;
  },
  fontMetrics: (fontPx) => ({ ascent: fontPx, capHeight: 0.7 * fontPx, descent: 0.2 * fontPx }),
};

const SENTENCE =
  'Nobody tells you this about starting a business from scratch with zero experience and no money at all';

function units(): CaptionUnit[] {
  return SENTENCE.split(' ').map((text, word) => ({
    words: [word],
    text,
    emphasis: false,
    startMs: word * 300,
    endMs: word * 300 + 280,
    highlightEndMs: word * 300 + 300,
  }));
}

function design(preset: Record<string, unknown>) {
  const json = {
    font: 'fonts/Anton-Regular.ttf',
    sizePx: 88,
    lineHeight: 1.15,
    color: '#FFFFFF',
    highlightColor: '#FFE14D',
    stroke: { color: '#111111', widthPx: 5 },
    bottomY: 1480,
    uppercase: true,
    defaultPreset: 'p',
    presets: { p: { label: 'P', treatment: { kind: 'strong' }, ...preset } },
  };
  const set = parseCaptionPresets(json, ctx);
  const found = set.ok ? set.value.presets.get('p')?.design : undefined;
  if (found === undefined) throw new Error(set.ok ? 'no preset' : set.error.message);
  return found;
}

/** FNV-1a over the JSON: enough to pin output without node:crypto in the domain. */
function hash(value: unknown): string {
  let h = 0x811c9dc5;
  for (const char of JSON.stringify(value)) {
    h ^= char.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

function lookOf(preset: Record<string, unknown>): CaptionLook {
  return captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), design(preset));
}

/** Pages and layouts as render-setup's layoutCaptions builds them. */
function laidOut(look: CaptionLook): CaptionLayout[] {
  const options = captionLayoutOptions(look);
  const pages = buildCaptionPages(units(), captionLineFits(measurer, options), look.lines);
  return pages.map((page) => layoutCaptionPage(page, measurer, options));
}

function everything(preset: Record<string, unknown>) {
  const d = design(preset);
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), d);
  const layouts = laidOut(look);
  const peak = look.highlight.kind === 'pop' ? look.highlight.scale : 1;
  const paints = layouts.flatMap((layout) =>
    layout.lines.flatMap((line) =>
      line.pieces.flatMap((piece) =>
        [1, (1 + peak) / 2, peak].map((popScale) =>
          captionPaintAt(layout, look, { unit: piece.unit, popScale }),
        ),
      ),
    ),
  );
  const box = captionBoxFor(layouts, look);
  const band = captionBandFor(NINE_SIXTEEN, { designSize: NINE_SIXTEEN, design: d });
  return { layouts: hash(layouts), paints: hash(paints), box: hash(box), band: hash(band) };
}

const WORD_POP = { lines: 'word', highlight: { kind: 'pop', scale: 1.15, ms: 180 } };
const TWO_LINE_POP = {
  lines: { max: 2, chars: 18 },
  highlight: { kind: 'pop', scale: 1.2, ms: 180 },
};

const RECORDED = [
  { layouts: 'be30abfd', paints: 'd8921', box: '80dec784', band: '98fc88ac' },
  { layouts: '5ec9f2a9', paints: '9e04d25a', box: '80ce6bfd', band: '9d811ea2' },
];

function withSpacing(preset: typeof WORD_POP | typeof TWO_LINE_POP, spacing: string) {
  return { ...preset, highlight: { ...preset.highlight, spacing } };
}

describe('pop spacing keep is today, byte for byte', () => {
  it('absent: word-pop and a two-line pop', () => {
    expect([everything(WORD_POP), everything(TWO_LINE_POP)]).toEqual(RECORDED);
  });

  it('"keep" written out is the same', () => {
    const keep = [withSpacing(WORD_POP, 'keep'), withSpacing(TWO_LINE_POP, 'keep')];
    expect(keep.map(everything)).toEqual(RECORDED);
  });
});

/**
 * Words at 88 px (Anton-like); the space is 20.63 px. Scales with the font size. Short
 * neighbours, so a 400 px word still fits one 680 px line at 1.2 with its full-peak gaps.
 */
const WIDTHS: Record<string, number> = { I: 40, A: 50, TELLS: 181.59, LONG: 400 };
const SPACE = 20.63;
const table: TextMeasurer = {
  measure: (text, fontPx) => {
    const words = text.split(' ');
    const sum = words.reduce((acc, word) => acc + (WIDTHS[word] ?? 0), 0);
    return ((sum + (words.length - 1) * SPACE) * fontPx) / 88;
  },
  fontMetrics: (fontPx) => ({ ascent: fontPx, capHeight: 0.7 * fontPx, descent: 0.2 * fontPx }),
};

function unit(text: string, word: number): CaptionUnit {
  return { words: [word], text, emphasis: false, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

function fullLook(scale: number, stroke: number): CaptionLook {
  const preset = {
    lines: { max: 2, chars: 28 },
    highlight: { kind: 'pop', scale, ms: 180, spacing: 'full' },
  };
  const { stroke: outline, ...rest } = design(preset);
  const d = stroke === 0 || outline === undefined ? rest : { ...rest, stroke: outline };
  return captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), d);
}

/** I, the spoken word, A on one line, laid out for `full`, painted at the peak. */
function poppedMidLine(scale: number, stroke: number, word: string) {
  const look = fullLook(scale, stroke);
  const spoken = unit(word, 1);
  const page = { lines: [[unit('I', 0), spoken, unit('A', 2)]], startMs: 0, endMs: 1 };
  const layout = layoutCaptionPage(page, table, captionLayoutOptions(look));
  const paint = captionPaintAt(layout, look, { unit: spoken, popScale: scale });
  const [left, right, run] = paint.runs;
  if (run?.pop === undefined || left === undefined || right === undefined) {
    throw new Error('expected I, A and a popped run');
  }
  const width = WIDTHS[word] ?? 0;
  const half = (run.pop.scale * width) / 2 + run.pop.scale * stroke;
  return {
    layout,
    scale: run.pop.scale,
    leftInk: run.pop.pivotX - half - (left.x + (WIDTHS.I ?? 0) + stroke),
    rightInk: right.x - stroke - (run.pop.pivotX + half),
    leftGap: run.x - (left.x + (WIDTHS.I ?? 0)),
    rightGap: right.x - (run.x + width),
  };
}

const CASES = [1.05, 1.2].flatMap((scale) =>
  [0, 5].flatMap((stroke) => ['TELLS', 'LONG'].map((word) => ({ scale, stroke, word }))),
);

describe('pop spacing full', () => {
  it.each(CASES)('peak $scale, stroke $stroke: $word reaches its full peak mid-line', (c) => {
    const found = poppedMidLine(c.scale, c.stroke, c.word);
    expect(found.layout.lines).toHaveLength(1);
    expect(found.layout.fontPx).toBe(88);
    expect(found.scale).toBe(c.scale);
    expect(found.leftInk).toBeGreaterThanOrEqual(POP_CLEARANCE * found.leftGap);
    expect(found.rightInk).toBeGreaterThanOrEqual(POP_CLEARANCE * found.rightGap);
    expect(found.leftInk).toBeGreaterThanOrEqual(POP_CLEARANCE * SPACE);
  });

  it.each([1.05, 1.2].flatMap((scale) => [0, 5].map((stroke) => ({ scale, stroke }))))(
    'the gap cap never bites on any word of a real page (peak $scale, stroke $stroke)',
    ({ scale, stroke }) => {
      const look = fullLook(scale, stroke);
      const width = captionLayoutOptions(look).maxWidth;
      for (const layout of laidOut(look)) {
        for (const line of layout.lines) {
          expect(line.width).toBeLessThanOrEqual(width);
          for (const piece of line.pieces) {
            const paint = captionPaintAt(layout, look, { unit: piece.unit, popScale: scale });
            const popped = paint.runs.filter((run) => run.pop !== undefined);
            expect(popped.map((run) => run.pop?.scale)).toEqual(popped.map(() => scale));
          }
        }
      }
    },
  );

  it('wraps a line that keep fits', () => {
    const keep = lookOf(TWO_LINE_POP);
    const full = lookOf(withSpacing(TWO_LINE_POP, 'full'));
    const keepLines = laidOut(keep).flatMap((layout) => layout.lines);
    const fullLines = laidOut(full).flatMap((layout) => layout.lines);
    expect(fullLines.length).toBeGreaterThan(keepLines.length);
    const fits = captionLineFits(measurer, captionLayoutOptions(full));
    const tooWide = keepLines.filter((line) => !fits(line.pieces.map((piece) => piece.unit)));
    expect(tooWide.length).toBeGreaterThan(0);
  });
});
