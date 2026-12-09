import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { captionBandFor } from './caption-band.js';
import { captionBoxFor } from './caption-box.js';
import { layoutCaptionPage, type CaptionLayout } from './caption-layout.js';
import {
  captionLookFor,
  captionPaintAt,
  captionPaintFor,
  captionTextArea,
  type CaptionDesign,
  type CaptionLook,
} from './caption-paint.js';
import { parseCaptionPresets } from './caption-presets.js';
import { captionLayoutOptions } from './caption-spacing.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';
import { isInsideBox, type Rect } from './geometry.js';

/**
 * Every plate, pill and popped word a page can draw stays inside the regions reserved for captions: the
 * render's caption box (`captionBoxFor`), the plan checks' band (`captionBandFor`) and, across,
 * the safe box. Checked over a grid of legal preset values, whatever word is spoken. sizePx
 * starts at 77, the smallest a style may set (captions.json rejects 40).
 */
const NINE_SIXTEEN = canvasSize('9:16');
const ctx = { styleId: 's', fontFiles: ['Anton-Regular.ttf'], designSize: NINE_SIXTEEN };

const BASE = {
  font: 'fonts/Anton-Regular.ttf',
  color: '#FFFFFF',
  highlightColor: '#FFE14D',
  bottomY: 1480,
  uppercase: true,
};

const TREATMENTS: Record<string, unknown> = {
  none: { kind: 'none' },
  soft: { kind: 'soft' },
  box: { kind: 'box', shape: 'block', color: '#111111', radiusPx: 18, padX: 24, padY: 6 },
};
const HIGHLIGHTS: Record<string, unknown> = {
  colour: { kind: 'colour' },
  box: { kind: 'box', color: '#D7263D' },
  'keyword-pill': { kind: 'keyword', style: 'pill', color: '#111111' },
  'pop-1.05': { kind: 'pop', scale: 1.05, ms: 180 },
  'pop-1.2': { kind: 'pop', scale: 1.2, ms: 180 },
  'pop-1.05-full': { kind: 'pop', scale: 1.05, ms: 180, spacing: 'full' },
  'pop-1.2-full': { kind: 'pop', scale: 1.2, ms: 180, spacing: 'full' },
};

const SECOND_LINE = {
  sizePx: 62,
  lineHeight: 1.2,
  gapPx: 12,
  maxLines: 2,
  color: '#FFFFFF',
  uppercase: false,
} as const;

/** Caption fonts as shares of the em: Anton, and a deeper face at the band's bound. */
const FONTS = {
  anton: { ascent: 1.17627, capHeight: 1760 / 2048, descent: 0.125 },
  deep: { ascent: 1.2, capHeight: 0.7, descent: 0.3 },
};

interface Case {
  readonly name: string;
  readonly design: CaptionDesign;
}

interface Point {
  readonly sizePx: number;
  readonly lineHeight: number;
  readonly t: string;
  readonly h: string;
  readonly max: number;
}

function points(): Point[] {
  return [77, 88, 160].flatMap((sizePx) =>
    [1.0, 1.15].flatMap((lineHeight) =>
      Object.keys(TREATMENTS).flatMap((t) =>
        Object.keys(HIGHLIGHTS).flatMap((h) =>
          [1, 2].map((max) => ({ sizePx, lineHeight, t, h, max })),
        ),
      ),
    ),
  );
}

function caseAt({ sizePx, lineHeight, t, h, max }: Point): Case {
  const preset = {
    label: 'X',
    lines: { max, chars: 18 },
    treatment: TREATMENTS[t],
    highlight: HIGHLIGHTS[h],
  };
  const json = { ...BASE, sizePx, lineHeight, defaultPreset: 'x', presets: { x: preset } };
  const set = parseCaptionPresets(json, ctx);
  const design = set.ok ? set.value.presets.get('x')?.design : undefined;
  const name = `${String(sizePx)}px ×${String(lineHeight)} ${t}/${h} ${String(max)} line`;
  if (design === undefined) {
    throw new Error(`${name} should be legal: ${set.ok ? '' : set.error.message}`);
  }
  return { name, design };
}

function cases(): Case[] {
  return points().map(caseAt);
}

function unit(text: string): CaptionUnit {
  return { words: [0], text, emphasis: true, startMs: 0, endMs: 1, highlightEndMs: 1 };
}

function metricsAt(font: keyof typeof FONTS, fontPx: number) {
  const em = FONTS[font];
  return {
    ascent: em.ascent * fontPx,
    capHeight: em.capHeight * fontPx,
    descent: em.descent * fontPx,
  };
}

/**
 * Pop spacing `full`: the page from layout itself, two equal words a line, as wide as layout
 * still fits them at the look's size (so the line runs about edge to edge).
 */
function spacedPage(look: CaptionLook, font: keyof typeof FONTS, lines: number) {
  const options = captionLayoutOptions(look);
  const units = Array.from({ length: 2 * lines }, (_, at) => unit(at % 2 === 0 ? 'LEFT' : 'RIGHT'));
  const page = {
    lines: [0, 2].slice(0, lines).map((at) => units.slice(at, at + 2)),
    startMs: 0,
    endMs: 1,
  };
  for (let share = 0.5; share > 0.1; share -= 0.005) {
    const word = share * options.maxWidth;
    const measurer = {
      measure: (text: string) => text.split(' ').length * word + (text.split(' ').length - 1) * 20,
      fontMetrics: (fontPx: number) => metricsAt(font, fontPx),
    };
    const layout = layoutCaptionPage(page, measurer, options);
    if (layout.lines.length === lines && layout.fontPx === look.fontPx) return { layout, units };
  }
  throw new Error('no LEFT RIGHT width fits a full-spacing line');
}

/** A page that fills the text area edge to edge on every line: two emphasised words a line. */
function fullPage(look: CaptionLook, font: keyof typeof FONTS, lines: number) {
  const { highlight } = look;
  if (highlight.kind === 'pop' && highlight.spacing === 'full') {
    return spacedPage(look, font, lines);
  }
  const width = captionTextArea(look).width;
  const fontPx = look.fontPx;
  const units: CaptionUnit[] = [];
  const placed = Array.from({ length: lines }, () => {
    const left = unit('LEFT');
    const right = unit('RIGHT');
    units.push(left, right);
    const half = Math.floor(width / 2);
    return {
      width,
      pieces: [
        { unit: left, text: 'LEFT', x: 0, width: half - 20 },
        { unit: right, text: 'RIGHT', x: half, width: width - half },
      ],
    };
  });
  const layout: CaptionLayout = {
    fontPx,
    metrics: metricsAt(font, fontPx),
    issues: [],
    lines: placed,
  };
  return { layout, units };
}

function outside(rect: Rect, region: Rect | undefined): boolean {
  return region === undefined || !isInsideBox(rect, region);
}

/** Each spoken run at the preset's peak: its ascent-to-descent rect, scaled. */
function poppedRects(look: CaptionLook, layout: CaptionLayout, spoken: CaptionUnit): Rect[] {
  if (look.highlight.kind !== 'pop') return [];
  const popScale = look.highlight.scale;
  const { metrics } = layout;
  const widths = new Map(layout.lines.flatMap((line) => line.pieces.map((p) => [p.text, p.width])));
  return captionPaintAt(layout, look, { unit: spoken, popScale }).runs.flatMap((run) => {
    if (run.pop === undefined) return [];
    const { scale, pivotX, pivotY } = run.pop;
    const half = ((widths.get(run.text) ?? 0) * scale) / 2;
    const top = pivotY - scale * (metrics.ascent - metrics.capHeight / 2);
    const bottom = pivotY + scale * (metrics.capHeight / 2 + metrics.descent);
    return [{ x: pivotX - half, y: top, width: 2 * half, height: bottom - top }];
  });
}

/** Every plate and pill, and every popped word at its peak, for each spoken unit. */
function drawn(look: CaptionLook, layout: CaptionLayout, units: CaptionUnit[]): Rect[] {
  return [undefined, ...units].flatMap((spoken) => [
    ...captionPaintFor(layout, spoken, look).plates.map((plate) => plate.rect),
    ...(spoken === undefined ? [] : poppedRects(look, layout, spoken)),
  ]);
}

function problems(test: Case, font: keyof typeof FONTS): string[] {
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), test.design);
  const lines = test.design.lines.kind === 'word' ? 1 : test.design.lines.max;
  const { layout, units } = fullPage(look, font, lines);
  const box = captionBoxFor([layout], look);
  const band = captionBandFor(NINE_SIXTEEN, { designSize: NINE_SIXTEEN, design: test.design });
  const { safeBox } = look;
  const found: string[] = [];
  for (const rect of drawn(look, layout, units)) {
    const { x, width } = rect;
    const where = `${test.name} (${font}): ${JSON.stringify(rect)}`;
    if (outside(rect, box)) found.push(`${where} outside box ${JSON.stringify(box)}`);
    if (outside(rect, band)) found.push(`${where} outside band ${JSON.stringify(band)}`);
    if (x < safeBox.x || x + width > safeBox.x + safeBox.width) {
      found.push(`${where} outside the safe box across`);
    }
  }
  return found;
}

describe('caption region holds every plate, pill and popped word', () => {
  const grid = cases();

  it('covers the whole grid of legal values', () => {
    expect(grid).toHaveLength(3 * 2 * 3 * 7 * 2);
  });

  it.each(Object.keys(FONTS) as (keyof typeof FONTS)[])(
    'inside captionBoxFor, captionBandFor and the safe box (%s metrics)',
    (font) => {
      expect(grid.flatMap((test) => problems(test, font))).toEqual([]);
    },
  );
  it.each(Object.keys(FONTS) as (keyof typeof FONTS)[])(
    'still inside them with a translation block under the lines (%s metrics, B28)',
    (font) => {
      const translation = { ...SECOND_LINE };
      const bilingual = grid.map((test) => ({
        name: `${test.name} + translation`,
        design: { ...test.design, translation },
      }));
      expect(bilingual.flatMap((test) => problems(test, font))).toEqual([]);
    },
  );
});
