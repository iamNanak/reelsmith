import type { TimelineWord } from '@reelsmith/schema';
import { PAUSE_MS } from './caption-units.js';
import { findNumberSpans } from './spoken-numbers.js';

export interface NumberWordsInput {
  readonly words: readonly TimelineWord[];
  /** The transcript's language (Hindi groups every amount the Indian way). */
  readonly language?: string;
  /** Word indexes the plan changed by hand (overrides, replace rules): never rewritten. */
  readonly manual: ReadonlySet<number>;
  /** Output ms of hard cuts and shot changes: a number never joins across one. */
  readonly breaksMs: readonly number[];
}

/** Whether `word` may continue the run ending in `previous`. */
function continues(previous: TimelineWord, word: TimelineWord, breaksMs: readonly number[]) {
  const gap = word.output.startMs - previous.output.endMs;
  const split = breaksMs.some((at) => at > previous.output.startMs && at <= word.output.startMs);
  return word.i === previous.i + 1 && gap < PAUSE_MS && !split;
}

interface Run {
  readonly words: TimelineWord[];
  /** False for a word the plan set by hand or joined: shown as it is. */
  readonly free: boolean;
}

/** Runs of words a number may be read from: kept in a row, not changed by hand, not joined. */
function runsOf(input: NumberWordsInput): Run[] {
  const { words, manual, breaksMs } = input;
  const joinedHeads = new Set(words.flatMap((word) => word.joinedTo ?? []));
  const free = (word: TimelineWord) =>
    !manual.has(word.i) && word.joinedTo === undefined && !joinedHeads.has(word.i);
  const runs: Run[] = [];
  for (const word of words) {
    const run = runs.at(-1);
    const last = run?.words.at(-1);
    const joins = run?.free === true && last !== undefined && continues(last, word, breaksMs);
    if (joins && free(word)) run.words.push(word);
    else runs.push({ words: [word], free: free(word) });
  }
  return runs;
}

/** A run with each number span shown as one word: the first word's text, the rest joined. */
function formatRun(run: readonly TimelineWord[], language: string | undefined): TimelineWord[] {
  const texts = run.map((word) => word.text);
  const spans = findNumberSpans(texts, language === undefined ? {} : { language });
  const out = [...run];
  for (const span of spans) {
    const head = run[span.start];
    if (head === undefined) continue;
    const spanned = run.slice(span.start, span.end);
    const emphasis = spanned.some((word) => word.emphasis);
    out[span.start] = { ...head, text: span.text, emphasis };
    for (let at = span.start + 1; at < span.end; at += 1) {
      const word = run[at];
      if (word !== undefined) out[at] = { ...word, joinedTo: head.i };
    }
  }
  return out;
}

/**
 * Spoken numbers shown as numerals ("five thousand dollars" → "$5,000"). Display text only:
 * every word keeps its own timing, and the words after a span's first join it (`joinedTo`), as
 * a `captions.replace` span does, so the amount lights up and wraps as one caption unit.
 */
export function formatNumberWords(input: NumberWordsInput): TimelineWord[] {
  return runsOf(input).flatMap((run) =>
    run.free ? formatRun(run.words, input.language) : run.words,
  );
}
