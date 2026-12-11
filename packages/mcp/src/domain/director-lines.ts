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

/** A beat at least this long may end at a clause mark or before running past `maxMs`. */
const MIN_BEAT_MS = 1_200;
/** A sentence's last words shorter than this stay with the beat before them. */
const MIN_TAIL_MS = 1_000;
/** Short beats: the first ends by this, so the hook's top half changes shot by 2 s. */
const HOOK_MAX_MS = 2_000;

/** When the line `i` is in ends anyway: its sentence end, or a pause. */
function naturalEndMs(words: readonly TranscriptWord[], i: number): number {
  for (let k = i; k < words.length; k++) {
    const word = words[k];
    const next = words[k + 1];
    if (word === undefined || next === undefined) return word?.range.endMs ?? 0;
    if (endsSentence(word.text) || next.range.startMs - word.range.endMs >= PAUSE_MS)
      return word.range.endMs;
  }
  return words.at(-1)?.range.endMs ?? 0;
}

/** Short beats (documentary) end at a clause mark or before the next word runs past maxMs, unless only a sliver of the sentence would be left. */
function beatEnds(
  words: readonly TranscriptWord[],
  at: { i: number; startMs: number; maxMs: number },
) {
  const word = words[at.i];
  const next = words[at.i + 1];
  if (word === undefined || next === undefined) return false;
  if (word.range.endMs - at.startMs < MIN_BEAT_MS) return false;
  const due = CLAUSE_END.test(word.text) || next.range.endMs - at.startMs > at.maxMs;
  // The hook's first shot must change by HOOK_MAX_MS, so it keeps no tail.
  if (at.maxMs <= HOOK_MAX_MS) return next.range.endMs - at.startMs > at.maxMs;
  return due && naturalEndMs(words, at.i + 1) - word.range.endMs >= MIN_TAIL_MS;
}

function lineEnds(
  words: readonly TranscriptWord[],
  at: { start: number; i: number; maxMs?: number },
) {
  const { start, i, maxMs } = at;
  const word = words[i];
  const next = words[i + 1];
  if (word === undefined || next === undefined) return true;
  if (endsSentence(word.text)) return true;
  if (next.range.startMs - word.range.endMs >= PAUSE_MS) return true;
  const startMs = words[start]?.range.startMs ?? word.range.startMs;
  if (maxMs !== undefined && beatEnds(words, { i, startMs, maxMs })) return true;
  return CLAUSE_END.test(word.text) && word.range.endMs - startMs >= LONG_LINE_MS;
}

/** Spoken text of words start..end, as written in the transcript. */
function spokenText(words: readonly TranscriptWord[], start: number, end: number): string {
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

/** The longest a beat may run: the hook's first is shorter. */
function beatMax(maxMs: number | undefined, first: boolean): number | undefined {
  if (maxMs === undefined) return undefined;
  return first ? Math.min(maxMs, HOOK_MAX_MS) : maxMs;
}

/**
 * The transcript cut into lines at sentence ends, pauses and (in long sentences) clause ends;
 * with `maxMs`, also into beats no longer than that. Words cut from the plan are left out;
 * `words` carry output times and their transcript `i`.
 */
export function directorLines(
  words: readonly TranscriptWord[],
  options: { readonly maxMs?: number | undefined } = {},
): DirectorLine[] {
  const lines: DirectorLine[] = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const max = beatMax(options.maxMs, lines.length === 0);
    const at = max === undefined ? { start, i } : { start, i, maxMs: max };
    if (!lineEnds(words, at)) continue;
    if (words.slice(start, i + 1).some((w) => cleanWord(w.text) !== '')) {
      lines.push(line(words, { start, end: i, n: lines.length + 1 }));
    }
    start = i + 1;
  }
  return lines;
}
