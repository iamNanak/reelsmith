import type { PlanIssue } from '@reelsmith/schema';
import type { CaptionFontMetrics, TextMeasurer } from '../ports/text-measurer.port.js';
import { graphemes } from './scripts.js';

/**
 * Lays out one translation segment (the second caption line) once, for every page it sits
 * under. Order of fixes: wrap at word boundaries into the look's `maxLines` lines at its size;
 * else shrink the whole block (never below the translation floor, 60 px at 1920 high); else keep
 * the floor size and use more lines, flagged `tooLong`. A word wider than a line (or a script
 * written without spaces, like Japanese) is cut at grapheme boundaries. Pure.
 */
export interface TranslationLayoutOptions {
  readonly maxWidth: number;
  readonly fontPx: number;
  readonly minFontPx: number;
  readonly maxLines: number;
  /** The translation's own flag (never the main line's). */
  readonly uppercase: boolean;
}

export interface TranslationLine {
  readonly text: string;
  /** Left edge, relative to the left of the text area (lines are centred in it). */
  readonly x: number;
  readonly width: number;
}

export interface TranslationLayout {
  readonly fontPx: number;
  readonly metrics: CaptionFontMetrics;
  readonly lines: readonly TranslationLine[];
  /** More lines than `maxLines` even at the floor size. */
  readonly tooLong: boolean;
}

interface Piece {
  readonly text: string;
  /** Glued to the piece before it (the rest of a word cut by width): no space between. */
  readonly glued: boolean;
}

interface Sizing {
  readonly measurer: TextMeasurer;
  readonly fontPx: number;
  readonly maxWidth: number;
}

const fits = (text: string, sizing: Sizing) =>
  sizing.measurer.measure(text, sizing.fontPx) <= sizing.maxWidth;

/** A word as pieces that each fit a line: itself, or grapheme runs when it is too wide. */
function wordPieces(word: string, sizing: Sizing): Piece[] {
  if (fits(word, sizing)) return [{ text: word, glued: false }];
  const pieces: Piece[] = [];
  let current = '';
  for (const grapheme of graphemes(word)) {
    if (current !== '' && !fits(current + grapheme, sizing)) {
      pieces.push({ text: current, glued: pieces.length > 0 });
      current = grapheme;
    } else {
      current += grapheme;
    }
  }
  if (current !== '') pieces.push({ text: current, glued: pieces.length > 0 });
  return pieces;
}

/** Greedy fill: each piece joins the line when the joined text still fits. */
function wrap(text: string, sizing: Sizing): string[] {
  const words = text.split(/\s+/u).filter((word) => word !== '');
  const lines: string[] = [];
  let current: string | undefined;
  for (const piece of words.flatMap((word) => wordPieces(word, sizing))) {
    const joined =
      current === undefined ? piece.text : current + (piece.glued ? '' : ' ') + piece.text;
    if (current === undefined || fits(joined, sizing)) {
      current = joined;
    } else {
      lines.push(current);
      current = piece.text;
    }
  }
  if (current !== undefined) lines.push(current);
  return lines;
}

/** The largest size from the look's down to the floor whose wrap needs at most maxLines. */
function fitted(text: string, measurer: TextMeasurer, options: TranslationLayoutOptions) {
  const { maxWidth, minFontPx } = options;
  let fontPx = Math.max(options.fontPx, minFontPx);
  let lines = wrap(text, { measurer, fontPx, maxWidth });
  while (lines.length > options.maxLines && fontPx > minFontPx) {
    fontPx -= 1;
    lines = wrap(text, { measurer, fontPx, maxWidth });
  }
  return { fontPx, lines };
}

export function layoutTranslation(
  text: string,
  measurer: TextMeasurer,
  options: TranslationLayoutOptions,
): TranslationLayout {
  // Locale-independent, like the main line's `shownText`. Known limitation: Turkish 'i' becomes
  // 'I', not 'İ' (and German 'ß' becomes 'SS'), so a designer keeps `uppercase` false (the
  // default) for a style meant for those languages. Devanagari, CJK and Arabic have no case.
  const shown = options.uppercase ? text.toUpperCase() : text;
  const { fontPx, lines } = fitted(shown, measurer, options);
  return {
    fontPx,
    metrics: measurer.fontMetrics(fontPx),
    lines: lines.map((line) => {
      const width = measurer.measure(line, fontPx);
      return { text: line, x: (options.maxWidth - width) / 2, width };
    }),
    tooLong: lines.length > options.maxLines,
  };
}

/** The render warning for a segment whose translation needs more lines than the look allows. */
export function translationTooLong(
  segment: { readonly startWord: number; readonly endWord: number },
  maxLines: number,
): PlanIssue {
  const words = `${String(segment.startWord)}–${String(segment.endWord)}`;
  return {
    severity: 'warning',
    code: 'CAPTION_TRANSLATION_TOO_LONG',
    path: 'captions.translation',
    message: `The translation of words ${words} needs more than ${String(maxLines)} line(s) even at the smallest size, so it takes an extra line.`,
    hint: 'Shorten that translation, or split the segment into shorter phrases.',
  };
}
