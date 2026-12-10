import type { TranscriptWord } from '@reelsmith/schema';
import { cleanWord, endsSentence } from './word-kinds.js';

/** A line of speech the director gives one treatment: a sentence, or a clause of a long one. */
export interface DirectorLine {
  /** `b1`, `b2`… in time order. */
  readonly id: string;
  readonly startWord: number;
  readonly endWord: number;
  /** Output ms (after the plan's cuts). */
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

/** A pause this long between words ends a line even without punctuation. */
const PAUSE_MS = 450;
/** A clause end (comma, dash) splits a sentence once the line is this long. */
const LONG_LINE_MS = 4_500;
const CLAUSE_END = /[,;:—–]["')\]]*$/u;

function lineEnds(words: readonly TranscriptWord[], start: number, i: number): boolean {
  const word = words[i];
  const next = words[i + 1];
  if (word === undefined || next === undefined) return true;
  if (endsSentence(word.text)) return true;
  if (next.range.startMs - word.range.endMs >= PAUSE_MS) return true;
  const startMs = words[start]?.range.startMs ?? word.range.startMs;
  return CLAUSE_END.test(word.text) && word.range.endMs - startMs >= LONG_LINE_MS;
}

/** Spoken text of words start..end, as written in the transcript. */
export function spokenText(words: readonly TranscriptWord[], start: number, end: number): string {
  return words
    .slice(start, end + 1)
    .map((word) => word.text.trim())
    .join(' ');
}

function line(words: readonly TranscriptWord[], span: { start: number; end: number; n: number }) {
  const { start, end, n } = span;
  const first = words[start];
  const last = words[end];
  return {
    id: `b${String(n)}`,
    startWord: first?.i ?? start,
    endWord: last?.i ?? end,
    startMs: first?.range.startMs ?? 0,
    endMs: last?.range.endMs ?? 0,
    text: spokenText(words, start, end),
  };
}

/**
 * The transcript cut into lines at sentence ends, pauses and (in long sentences) clause ends.
 * Words cut from the plan are left out; `words` carry output times and their transcript `i`.
 */
export function directorLines(words: readonly TranscriptWord[]): DirectorLine[] {
  const lines: DirectorLine[] = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    if (!lineEnds(words, start, i)) continue;
    if (words.slice(start, i + 1).some((w) => cleanWord(w.text) !== '')) {
      lines.push(line(words, { start, end: i, n: lines.length + 1 }));
    }
    start = i + 1;
  }
  return lines;
}
