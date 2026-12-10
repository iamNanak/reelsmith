import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { endsSentence } from './word-kinds.js';

/** A pause this long ends a sentence even without punctuation (whisper often drops it). */
const PAUSE_BREAK_MS = 900;
/** Room kept before the first word and after the last, so no syllable is clipped. */
const LEAD_MS = 150;
const TAIL_MS = 250;
/** VAD may hear a trailing or leading sound the word timing missed; follow it this far. */
const VAD_REACH_MS = 500;
/** Never run into the neighbouring word: keep this gap to it. */
const NEIGHBOUR_GAP_MS = 40;

export interface Sentence {
  readonly startWord: number;
  readonly endWord: number;
  readonly startMs: number;
  readonly endMs: number;
  /** Ends on . ! ? rather than only on a pause. */
  readonly complete: boolean;
}

/** Sentences by punctuation, or by a long pause when whisper left the punctuation out. */
export function sentencesOf(words: readonly TranscriptWord[]): Sentence[] {
  const sentences: Sentence[] = [];
  let start = 0;
  words.forEach((word, index) => {
    const next = words[index + 1];
    const punctuated = endsSentence(word.text);
    const paused = next !== undefined && next.range.startMs - word.range.endMs >= PAUSE_BREAK_MS;
    if (!punctuated && !paused && next !== undefined) return;
    const first = words[start];
    if (first !== undefined) {
      sentences.push({
        startWord: first.i,
        endWord: word.i,
        startMs: first.range.startMs,
        endMs: word.range.endMs,
        complete: punctuated,
      });
    }
    start = index + 1;
  });
  return sentences;
}

export interface SpanEdges {
  readonly words: readonly TranscriptWord[];
  readonly speech: readonly TimeRange[];
  readonly durationMs: number;
}

/** How far VAD heard voice beyond a word edge (before its start, or after its end). */
function voiceReach(
  speech: readonly TimeRange[],
  word: TranscriptWord,
  side: 'in' | 'out',
): number {
  const { startMs, endMs } = word.range;
  if (side === 'in') {
    const voice = speech.find((r) => r.startMs <= startMs && r.endMs > startMs);
    return voice === undefined ? 0 : startMs - voice.startMs;
  }
  const voice = speech.find((r) => r.startMs < endMs && r.endMs >= endMs);
  return voice === undefined ? 0 : voice.endMs - endMs;
}

const pad = (floor: number, reach: number): number =>
  Math.max(floor, Math.min(VAD_REACH_MS, reach));

/**
 * Source times for a span of whole words: a little room either side, stretched to the voice
 * VAD heard around the edge words, but never into the word before or after.
 */
export function spanTimes(
  edges: SpanEdges,
  span: { startWord: number; endWord: number },
): TimeRange {
  const { words, speech, durationMs } = edges;
  const first = words[span.startWord];
  const last = words[span.endWord];
  if (first === undefined || last === undefined) return { startMs: 0, endMs: durationMs };
  const before = words[span.startWord - 1];
  const after = words[span.endWord + 1];
  const floor = before === undefined ? 0 : before.range.endMs + NEIGHBOUR_GAP_MS;
  const ceiling = after === undefined ? durationMs : after.range.startMs - NEIGHBOUR_GAP_MS;
  const startMs = Math.max(
    floor,
    first.range.startMs - pad(LEAD_MS, voiceReach(speech, first, 'in')),
  );
  const endMs = Math.min(ceiling, last.range.endMs + pad(TAIL_MS, voiceReach(speech, last, 'out')));
  return {
    startMs: Math.round(Math.max(0, Math.min(startMs, first.range.startMs))),
    endMs: Math.round(Math.min(durationMs, Math.max(endMs, last.range.endMs))),
  };
}
