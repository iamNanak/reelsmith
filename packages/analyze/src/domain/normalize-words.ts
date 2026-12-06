import type { TranscriptWord } from '@reelsmith/schema';
import type { RawWord } from './tokens-to-words.js';

/** Room given to a word whisper reported with no length (common with DTW timing). */
export const MIN_WORD_MS = 80;

export interface NormalizeOptions {
  readonly durationMs: number;
}

interface Span {
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
}

/**
 * Makes whisper's words safe for TranscriptSchema: integer times inside the clip, sorted,
 * no overlaps (the earlier word is trimmed) and no zero-length words (given room up to the
 * next word, or merged into a neighbour when there is none).
 */
export function normalizeWords(
  words: readonly RawWord[],
  { durationMs }: NormalizeOptions,
): TranscriptWord[] {
  const spans = words
    .map((word) => clampSpan(word, durationMs))
    .filter((span) => span.text !== '')
    .sort((a, b) => a.startMs - b.startMs);
  const out: Span[] = [];
  let pending = '';
  spans.forEach((span, k) => {
    const nextStart = Math.min(spans[k + 1]?.startMs ?? durationMs, durationMs);
    const placed = place({ span, previous: out.at(-1), nextStart });
    if (placed === undefined) {
      pending = mergeInto(out, span.text, pending);
      return;
    }
    out.push({ ...placed, text: joinText(pending, placed.text) });
    pending = '';
  });
  return out.map((span, i) => ({
    i,
    text: span.text,
    range: { startMs: span.startMs, endMs: span.endMs },
    confidence: span.confidence,
    filler: false,
  }));
}

function clampSpan(word: RawWord, durationMs: number): Span {
  const clamp = (ms: number) => Math.min(durationMs, Math.max(0, Math.round(ms)));
  return {
    text: word.text.trim(),
    startMs: clamp(word.startMs),
    endMs: clamp(word.endMs),
    confidence: Math.min(1, Math.max(0, word.confidence)),
  };
}

interface PlaceInput {
  readonly span: Span;
  readonly previous: Span | undefined;
  readonly nextStart: number;
}

/** Fits a word after the previous one; undefined when there is no room for it at all. */
function place({ span, previous, nextStart }: PlaceInput): Span | undefined {
  let startMs = span.startMs;
  if (previous !== undefined && startMs < previous.endMs) {
    if (startMs > previous.startMs) {
      previous.endMs = startMs;
    } else {
      startMs = previous.endMs;
    }
  }
  let endMs = Math.max(span.endMs, startMs);
  if (endMs === startMs) {
    endMs = Math.max(startMs, Math.min(startMs + MIN_WORD_MS, nextStart));
  }
  return endMs > startMs ? { ...span, startMs, endMs } : undefined;
}

/** Appends text to the last kept word; returns text still waiting for a word to join. */
function mergeInto(out: Span[], text: string, pending: string): string {
  const last = out.at(-1);
  if (last === undefined) {
    return joinText(pending, text);
  }
  last.text = joinText(last.text, joinText(pending, text));
  return '';
}

function joinText(a: string, b: string): string {
  return a === '' ? b : `${a} ${b}`;
}
