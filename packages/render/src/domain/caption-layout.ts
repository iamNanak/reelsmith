import type { PlanIssue } from '@reelsmith/schema';
import type { CaptionFontMetrics, InkExtent, TextMeasurer } from '../ports/text-measurer.port.js';
import type { CaptionPage, LineFits } from './caption-pages.js';
import { spacedPad, type SpacedPop } from './caption-pop.js';
import type { TranslationLayout } from './caption-translation-layout.js';
import type { CaptionUnit } from './caption-units.js';
import { graphemes } from './scripts.js';

/**
 * Fits one caption page into the safe width. Order of fixes: keep the style's size; else shrink
 * the whole page (never below the 77 px floor); else break the line by width, splitting an
 * over-long word at grapheme boundaries (and warning only then). Pages built with
 * `captionLineFits` only reach the last step for a single word wider than the box.
 */
export interface CaptionLayoutOptions {
  readonly maxWidth: number;
  readonly fontPx: number;
  readonly minFontPx: number;
  /** Lay out (and so draw) the upper-cased text. */
  readonly uppercase?: boolean;
  /**
   * Pop spacing `full` only: widen each word gap so a word at this peak clears its neighbours
   * (lines are measured with those gaps, so they wrap sooner). Absent: plain spaces.
   */
  readonly pop?: SpacedPop;
}

/**
 * The text a caption shows. Upper-casing is locale-independent, so it is the same on every
 * machine: 'ß' → 'SS', and scripts without case (Devanagari) are unchanged.
 */
export function shownText(text: string, uppercase: boolean | undefined): string {
  return uppercase === true ? text.toUpperCase() : text;
}

interface PlacedPiece {
  readonly unit: CaptionUnit;
  readonly text: string;
  /** Left edge, relative to the left of the safe box. */
  readonly x: number;
  readonly width: number;
}

interface PlacedLine {
  readonly pieces: readonly PlacedPiece[];
  readonly width: number;
}

export interface CaptionLayout {
  readonly fontPx: number;
  /** The caption font's metrics at `fontPx`, for plates that hug the text. */
  readonly metrics: CaptionFontMetrics;
  readonly lines: readonly PlacedLine[];
  /** Each line's shaped ink around its baseline, when the measurer shapes real fonts. */
  readonly lineInk?: readonly InkExtent[];
  readonly issues: readonly PlanIssue[];
  /** The page's translation segment, laid out once per segment; absent for none drawn. */
  readonly translation?: TranslationLayout;
}

interface Token {
  readonly unit: CaptionUnit;
  readonly text: string;
}

interface Sizing {
  readonly measurer: TextMeasurer;
  readonly fontPx: number;
  readonly pop?: SpacedPop;
}

function sizingAt(measurer: TextMeasurer, fontPx: number, options: CaptionLayoutOptions): Sizing {
  return options.pop === undefined ? { measurer, fontPx } : { measurer, fontPx, pop: options.pop };
}

/** Each token's width and the gap after it (0 after the last): a space, widened for `full`. */
function spaced(tokens: readonly Token[], sizing: Sizing) {
  const { measurer, fontPx, pop } = sizing;
  const space = measurer.measure(' ', fontPx);
  const widths = tokens.map((token) => measurer.measure(token.text, fontPx));
  const pads = widths.map((width) => (pop === undefined ? 0 : spacedPad(width, space, pop)));
  return widths.map((width, at) => {
    const next = pads[at + 1];
    return { width, gap: next === undefined ? 0 : (pads[at] ?? 0) + space + next };
  });
}

function lineWidth(tokens: readonly Token[], sizing: Sizing): number {
  if (sizing.pop !== undefined) {
    return spaced(tokens, sizing).reduce((sum, token) => sum + token.width + token.gap, 0);
  }
  const text = tokens.map((token) => token.text).join(' ');
  return sizing.measurer.measure(text, sizing.fontPx);
}

/**
 * The page-building check that matches this layout: a line fits when, measured exactly as
 * layout measures it (same text, same measurer), it is no wider than the box at the smallest
 * size. Pages built with it never need re-wrapping; only a single over-long word still splits.
 */
export function captionLineFits(measurer: TextMeasurer, options: CaptionLayoutOptions): LineFits {
  const sizing = sizingAt(measurer, options.minFontPx, options);
  return (line) => {
    const tokens = line.map((unit) => ({ unit, text: shownText(unit.text, options.uppercase) }));
    return lineWidth(tokens, sizing) <= options.maxWidth;
  };
}

function widest(lines: readonly (readonly Token[])[], sizing: Sizing): number {
  return Math.max(0, ...lines.map((line) => lineWidth(line, sizing)));
}

function fittingSize(
  lines: readonly (readonly Token[])[],
  measurer: TextMeasurer,
  options: CaptionLayoutOptions,
) {
  const width = widest(lines, sizingAt(measurer, options.fontPx, options));
  if (width <= options.maxWidth) return options.fontPx;
  let fontPx = Math.max(options.minFontPx, Math.floor((options.fontPx * options.maxWidth) / width));
  while (
    fontPx > options.minFontPx &&
    widest(lines, sizingAt(measurer, fontPx, options)) > options.maxWidth
  ) {
    fontPx -= 1;
  }
  return fontPx;
}

/** Cuts one token into grapheme runs that each fit `maxWidth`. */
function splitToken(token: Token, sizing: Sizing, maxWidth: number): Token[] {
  const pieces: Token[] = [];
  let current = '';
  for (const grapheme of graphemes(token.text)) {
    const candidate = current + grapheme;
    if (current !== '' && sizing.measurer.measure(candidate, sizing.fontPx) > maxWidth) {
      pieces.push({ unit: token.unit, text: current });
      current = grapheme;
    } else {
      current = candidate;
    }
  }
  if (current !== '') pieces.push({ unit: token.unit, text: current });
  return pieces;
}

interface Rewrapped {
  readonly lines: Token[][];
  /** Word indexes of the tokens that were cut mid-word. */
  readonly split: number[];
}

/** Re-wraps a too-wide line by width, splitting any token wider than a whole line. */
function rewrap(line: readonly Token[], sizing: Sizing, maxWidth: number): Rewrapped {
  const split: number[] = [];
  const tokens = line.flatMap((token) => {
    const pieces = splitToken(token, sizing, maxWidth);
    if (pieces.length > 1) split.push(...token.unit.words);
    return pieces;
  });
  const lines: Token[][] = [];
  for (const token of tokens) {
    const last = lines.at(-1);
    if (last !== undefined && lineWidth([...last, token], sizing) <= maxWidth) last.push(token);
    else lines.push([token]);
  }
  return { lines, split };
}

/** Pop spacing `full`: each word after the widened gap before it. */
function placeSpaced(line: readonly Token[], sizing: Sizing, maxWidth: number): PlacedLine {
  const tokens = spaced(line, sizing);
  const width = tokens.reduce((sum, token) => sum + token.width + token.gap, 0);
  let x = (maxWidth - width) / 2;
  const pieces = line.map((token, at) => {
    const { width: pieceWidth, gap } = tokens[at] ?? { width: 0, gap: 0 };
    const piece = { unit: token.unit, text: token.text, x, width: pieceWidth };
    x += pieceWidth + gap;
    return piece;
  });
  return { pieces, width };
}

function place(line: readonly Token[], sizing: Sizing, maxWidth: number): PlacedLine {
  if (sizing.pop !== undefined) return placeSpaced(line, sizing, maxWidth);
  const width = lineWidth(line, sizing);
  const space = sizing.measurer.measure(' ', sizing.fontPx);
  let x = (maxWidth - width) / 2;
  const pieces = line.map((token) => {
    const pieceWidth = sizing.measurer.measure(token.text, sizing.fontPx);
    const piece = { unit: token.unit, text: token.text, x, width: pieceWidth };
    x += pieceWidth + space;
    return piece;
  });
  return { pieces, width };
}

function splitWarning(words: readonly number[]): PlanIssue {
  return {
    severity: 'warning',
    code: 'CAPTION_WORD_SPLIT',
    path: 'captions',
    message: `Caption word(s) ${words.join(', ')} are too long for one line even at the smallest size, so they wrap mid-word.`,
    hint: 'Add a caption override (or a `captions.replace` entry) with a shorter spelling, or cut the word.',
  };
}

export function layoutCaptionPage(
  page: CaptionPage,
  measurer: TextMeasurer,
  options: CaptionLayoutOptions,
): CaptionLayout {
  const lines: Token[][] = page.lines.map((line) =>
    line.map((unit) => ({ unit, text: shownText(unit.text, options.uppercase) })),
  );
  const sizing = sizingAt(measurer, fittingSize(lines, measurer, options), options);
  const tooWide = (line: readonly Token[]) => lineWidth(line, sizing) > options.maxWidth;
  const rewrapped = lines.map((line) =>
    tooWide(line) ? rewrap(line, sizing, options.maxWidth) : { lines: [line], split: [] },
  );
  const fitted = rewrapped.flatMap((result) => result.lines);
  const split = rewrapped.flatMap((result) => result.split);
  const placed = fitted.map((line) => place(line, sizing, options.maxWidth));
  const lineInk = inkOf(placed, measurer, sizing.fontPx);
  return {
    fontPx: sizing.fontPx,
    metrics: measurer.fontMetrics(sizing.fontPx),
    lines: placed,
    ...(lineInk === undefined ? {} : { lineInk }),
    issues: split.length === 0 ? [] : [splitWarning(split)],
  };
}

function inkOf(lines: readonly PlacedLine[], measurer: TextMeasurer, fontPx: number) {
  if (measurer.inkExtent === undefined || lines.length < 2) return undefined;
  return lines.map(
    (line) =>
      measurer.inkExtent?.(line.pieces.map((piece) => piece.text).join(' '), fontPx) ?? {
        above: 0,
        below: 0,
      },
  );
}
