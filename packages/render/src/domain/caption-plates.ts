import type { Highlight, Treatment } from './caption-axes.js';
import type { CaptionFontMetrics } from '../ports/text-measurer.port.js';
import { pillShapeOf, shapePadX, shapeSlackPx } from './caption-shape-pills.js';
import type { Point } from './caption-shapes.js';
import type { Rect } from './geometry.js';

/**
 * The geometry of what sits behind caption text: a box treatment's plates and a highlight's
 * pills. Both share one rule for their rows (from the caption font's metrics) and one padding,
 * so the paint, the render's caption box and the plan checks' band reserve the same room.
 */

/** An opaque rounded plate or pill behind caption text, in frame pixels. */
export interface Plate {
  readonly rect: Rect;
  readonly radiusPx: number;
  /** '#RRGGBB' or '#RRGGBBAA'. */
  readonly color: string;
  /** A key-word shape: this polygon is filled instead of the rounded `rect`. */
  readonly outline?: readonly Point[];
  /** 0–1, on top of the colour's own alpha (tape fading in); absent: opaque. */
  readonly opacity?: number;
}

/** Where a line sits: its top, left edge (its first run) and laid-out width. */
export interface LineBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

interface Rows {
  readonly top: number;
  readonly bottom: number;
}

/**
 * A plate's top and bottom around one line, from the caption font's metrics (never the line's
 * glyphs): padY above the capitals and padY below the descenders. Pills use the same rows.
 */
export function plateRows(line: { readonly y: number }, metrics: CaptionFontMetrics, padY: number) {
  const baseline = line.y + metrics.ascent;
  return {
    top: Math.round(baseline - metrics.capHeight - padY),
    bottom: Math.round(baseline + metrics.descent + padY),
  };
}

/** The padding and corner radius of every plate and pill one caption look draws. */
export interface MarkPad {
  readonly padX: number;
  readonly padY: number;
  readonly radiusPx: number;
  /**
   * A shaped key word's extra room on every side (already in padY): the shape's rect is built
   * with padY − slackPx, and the text area keeps it clear at the sides. Absent: no shapes.
   */
  readonly slackPx?: number;
}

/** Highlights with a pill: box and marker behind the spoken unit, keyword behind emphasis. */
function drawsPills(highlight: Highlight): boolean {
  if (highlight.kind === 'box' || highlight.kind === 'marker') return true;
  return highlight.kind === 'keyword' && highlight.style === 'pill';
}

/**
 * What a look draws behind its text: a box treatment's own padding (pills then match its
 * plates), else for a pill highlight the engine default, as shares of the look's font size so
 * it scales with the canvas and with a size tweak (at 88 px: padX 11, padY 6, radius
 * 18). That padY and radius are the spec's box plate example; padX stays under half of a word
 * gap (Anton's is about 0.3 em), so pills on two neighbouring keywords never touch. Undefined
 * when the look draws neither plates nor pills. One pad per look, never per page: a page
 * shrunk below the look's size keeps it, so the text area, the paint box and the pills agree.
 * A shaped key-word look adds its slack to padY (so plan checks reserve it too), and tape
 * reaches 0.2 em past the word.
 */
export function markPad(look: MarkLook): MarkPad | undefined {
  const pad = basePad(look);
  const shaping = pillShapeOf(look.highlight);
  if (pad === undefined || shaping === undefined) return pad;
  const slackPx = shapeSlackPx(look.fontPx);
  const padX = shapePadX(shaping.shape, look.fontPx, pad.padX);
  return { ...pad, padX, padY: pad.padY + slackPx, slackPx };
}

/** The room a look's pills need beside the text area: the side pad plus any shape slack. */
export function markInset(look: MarkLook): number {
  const pad = markPad(look);
  return pad === undefined ? 0 : pad.padX + (pad.slackPx ?? 0);
}

interface MarkLook {
  readonly fontPx: number;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
}

/** The pad before any shape: the box treatment's, or the engine default for a pill highlight. */
function basePad(look: MarkLook): MarkPad | undefined {
  const { treatment, fontPx } = look;
  if (treatment.kind === 'box') {
    const { padX, padY, radiusPx } = treatment;
    return { padX, padY, radiusPx };
  }
  if (!drawsPills(look.highlight)) return undefined;
  // A marker is a flat highlighter bar, not a rounded pill.
  const radius = look.highlight.kind === 'marker' ? 0.06 : 0.2;
  return {
    padX: Math.round(fontPx * 0.12),
    padY: Math.round(fontPx * 0.07),
    radiusPx: Math.round(fontPx * radius),
  };
}

/** A plate or pill rect: `x`…`x + width` grown by padX each side, over `rows`. */
export function padRect(span: { x: number; width: number }, rows: Rows, padX: number): Rect {
  return {
    x: span.x - padX,
    y: rows.top,
    width: span.width + 2 * padX,
    height: rows.bottom - rows.top,
  };
}

/** The lines of a page, as the paint stacks them. */
export interface PageLines {
  readonly top: number;
  readonly count: number;
  readonly lineHeightPx: number;
  readonly metrics: CaptionFontMetrics;
}

/**
 * The rows every plate or pill on a page can reach, whatever word is lit: from the first
 * line's plate top to the last line's plate bottom. Undefined for a page without lines.
 */
export function markedRows(page: PageLines, padY: number): Rows | undefined {
  if (page.count === 0) return undefined;
  const last = { y: page.top + (page.count - 1) * page.lineHeightPx };
  return {
    top: plateRows({ y: page.top }, page.metrics, padY).top,
    bottom: plateRows(last, page.metrics, padY).bottom,
  };
}

export interface PlateInput {
  readonly lines: readonly LineBox[];
  readonly metrics: CaptionFontMetrics;
  readonly box: Extract<Treatment, { kind: 'box' }>;
  /** The drawn words on their lines; `word` plates go behind these (else one per line). */
  readonly words?: readonly {
    readonly x: number;
    readonly width: number;
    readonly line: LineBox;
  }[];
}

/** One plate per line, one around all lines for `block`, or one per drawn word for `word`. */
export function platesFor({ lines, metrics, box, words }: PlateInput): Plate[] {
  const { padX, padY, radiusPx, color } = box;
  const plate = (span: { x: number; width: number }, rows: Rows): Plate => ({
    rect: padRect(span, rows, padX),
    radiusPx,
    color,
  });
  if (box.shape === 'word' && words !== undefined) {
    return words.map((word) => plate(word, plateRows(word.line, metrics, padY)));
  }
  if (box.shape !== 'block') {
    return lines.map((line) => plate(line, plateRows(line, metrics, padY)));
  }
  const [first] = lines;
  const last = lines.at(-1);
  if (first === undefined || last === undefined) return [];
  const width = Math.max(...lines.map((line) => line.width));
  const x = Math.min(...lines.map((line) => line.x));
  const rows = {
    top: plateRows(first, metrics, padY).top,
    bottom: plateRows(last, metrics, padY).bottom,
  };
  return [plate({ x, width }, rows)];
}
