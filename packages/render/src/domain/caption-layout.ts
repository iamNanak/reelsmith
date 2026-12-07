import type { PlanIssue } from '@reelsmith/schema';
import type { TextMeasurer } from '../ports/text-measurer.port.js';
import type { CaptionPage } from './caption-pages.js';
import type { CaptionUnit } from './caption-units.js';
import { graphemes } from './scripts.js';

/**
 * Fits one caption page into the safe width. Order of fixes: keep the style's size; else shrink
 * the whole page (never below the 77 px floor); else split an over-long word at grapheme
 * boundaries onto extra lines and warn.
 */
export interface CaptionLayoutOptions {
  readonly maxWidth: number;
  readonly fontPx: number;
  readonly minFontPx: number;
  /** Lay out (and so draw) the upper-cased text. */
  readonly uppercase?: boolean;
}

/**
 * The text a caption shows. Upper-casing is locale-independent, so it is the same on every
 * machine: 'ß' → 'SS', and scripts without case (Devanagari) are unchanged.
 */
export function shownText(text: string, uppercase: boolean | undefined): string {
  return uppercase === true ? text.toUpperCase() : text;
}

export interface PlacedPiece {
  readonly unit: CaptionUnit;
  readonly text: string;
  /** Left edge, relative to the left of the safe box. */
  readonly x: number;
  readonly width: number;
}

export interface PlacedLine {
  readonly pieces: readonly PlacedPiece[];
  readonly width: number;
}

export interface CaptionLayout {
  readonly fontPx: number;
  readonly lines: readonly PlacedLine[];
  readonly issues: readonly PlanIssue[];
}

interface Token {
  readonly unit: CaptionUnit;
  readonly text: string;
}

interface Sizing {
  readonly measurer: TextMeasurer;
  readonly fontPx: number;
}

function lineWidth(tokens: readonly Token[], sizing: Sizing): number {
  const text = tokens.map((token) => token.text).join(' ');
  return sizing.measurer.measure(text, sizing.fontPx);
}

function widest(lines: readonly (readonly Token[])[], sizing: Sizing): number {
  return Math.max(0, ...lines.map((line) => lineWidth(line, sizing)));
}

function fittingSize(
  lines: readonly (readonly Token[])[],
  measurer: TextMeasurer,
  options: CaptionLayoutOptions,
) {
  const width = widest(lines, { measurer, fontPx: options.fontPx });
  if (width <= options.maxWidth) return options.fontPx;
  let fontPx = Math.max(options.minFontPx, Math.floor((options.fontPx * options.maxWidth) / width));
  while (fontPx > options.minFontPx && widest(lines, { measurer, fontPx }) > options.maxWidth) {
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

/** Re-wraps a too-wide line by width, splitting any token wider than a whole line. */
function rewrap(line: readonly Token[], sizing: Sizing, maxWidth: number): Token[][] {
  const tokens = line.flatMap((token) => splitToken(token, sizing, maxWidth));
  const lines: Token[][] = [];
  for (const token of tokens) {
    const last = lines.at(-1);
    if (last !== undefined && lineWidth([...last, token], sizing) <= maxWidth) last.push(token);
    else lines.push([token]);
  }
  return lines;
}

function place(line: readonly Token[], sizing: Sizing, maxWidth: number): PlacedLine {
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
    hint: 'Add a caption override with a shorter spelling, or cut the word.',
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
  const sizing = { measurer, fontPx: fittingSize(lines, measurer, options) };
  const tooWide = (line: readonly Token[]) => lineWidth(line, sizing) > options.maxWidth;
  const split = lines.filter(tooWide).flatMap((line) => line.flatMap((token) => token.unit.words));
  const fitted = lines.flatMap((line) =>
    tooWide(line) ? rewrap(line, sizing, options.maxWidth) : [line],
  );
  return {
    fontPx: sizing.fontPx,
    lines: fitted.map((line) => place(line, sizing, options.maxWidth)),
    issues: split.length === 0 ? [] : [splitWarning(split)],
  };
}
