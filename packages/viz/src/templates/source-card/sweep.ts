import type { Motion } from '../../domain/motion.js';
import { matchSpoken, type WordMatch } from '../../domain/quote-match.js';
import { cardWords } from '../receipt-card/spoken-marks.js';
import type { Quote } from './slots.schema.js';

/** An unread quote after the first starts this long after the one before it ends. */
export const SWEEP_GAP_MS = 400;
/** The camera moves from one quote to the next over this long, from the next one's sweep start. */
export const PAN_MS = 500;
const MIN_LINE_MS = 400;
const MAX_LINE_MS = 1200;
const UNMATCHED_LINE_MS = 600;

/** When one quote's marker sweeps and how its length splits across the quote's lines. */
export interface Sweep {
  readonly startMs: number;
  readonly ms: number;
  /** Each line's width (its box's width share of the screenshot), top line first. */
  readonly widths: readonly number[];
}

function matchesOf(quote: Quote, motion: Motion): WordMatch[] {
  const spoken = motion.spoken ?? [];
  if (spoken.length === 0) return [];
  return matchSpoken(cardWords(quote.text), spoken);
}

function linesOf(quote: Quote): number {
  return Math.max(1, quote.boxes?.length ?? 0);
}

/**
 * When the marker starts on `quote`: its `atWord` as spoken (or the next spoken word), else the first word the speaker reads
 * from it, else `afterMs` (the previous quote's end) plus the gap, else when values settle.
 */
export function sweepStartMs(quote: Quote, motion: Motion, afterMs?: number): number {
  if (quote.atWord !== undefined) {
    const atWord = quote.atWord;
    // A cut word is never spoken: start on the first spoken word from it on, as steps do.
    const word = motion.spoken?.find((w) => w.i >= atWord);
    if (word !== undefined) return word.startMs;
  }
  const matches = matchesOf(quote, motion);
  if (matches.length > 0) return Math.min(...matches.map((m) => m.startMs));
  return afterMs === undefined ? motion.settleMs : afterMs + SWEEP_GAP_MS;
}

/** How long the sweep over `quote` takes: as long as it is read, within 0.4–1.2 s a line. */
export function sweepMs(quote: Quote, motion: Motion): number {
  const lines = linesOf(quote);
  const matches = matchesOf(quote, motion);
  if (matches.length === 0) return UNMATCHED_LINE_MS * lines;
  const span =
    Math.max(...matches.map((m) => m.endMs)) - Math.min(...matches.map((m) => m.startMs));
  return Math.min(MAX_LINE_MS * lines, Math.max(MIN_LINE_MS * lines, span));
}

/**
 * Every quote's sweep, in order; an unread quote follows the one before it. A quote never starts
 * before the one before it ends, nor within `PAN_MS` of its start, so sweeps never overlap and the
 * camera never cuts a pan short.
 */
export function quoteSweeps(quotes: readonly Quote[], motion: Motion): Sweep[] {
  const sweeps: Sweep[] = [];
  quotes.forEach((quote, k) => {
    const previous = sweeps.at(-1);
    const after =
      k === 0 || previous === undefined
        ? undefined
        : previous.startMs + Math.max(previous.ms, PAN_MS);
    sweeps.push({
      startMs: Math.max(after ?? -Infinity, sweepStartMs(quote, motion, after)),
      ms: sweepMs(quote, motion),
      widths: (quote.boxes ?? []).map((box) => box.width),
    });
  });
  return sweeps;
}

/** How much of `line` the marker covers at `localMs`, 0..1: left to right, line after line. */
export function lineShown(sweep: Sweep, localMs: number, line: number): number {
  const total = sweep.widths.reduce((sum, width) => sum + width, 0);
  const width = sweep.widths[line] ?? 0;
  if (total <= 0 || width <= 0 || sweep.ms <= 0) return localMs >= sweep.startMs ? 1 : 0;
  const before = sweep.widths.slice(0, line).reduce((sum, w) => sum + w, 0);
  const swept = ((localMs - sweep.startMs) / sweep.ms) * total;
  return Math.min(1, Math.max(0, (swept - before) / width));
}
