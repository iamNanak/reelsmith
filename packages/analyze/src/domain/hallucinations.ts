import type { TimeRange } from '@reelsmith/schema';
import type { RawWord } from './tokens-to-words.js';

export interface HallucinationOptions {
  /** Voice-activity segments; undefined when VAD did not run (speech rules are skipped). */
  readonly speech?: readonly TimeRange[];
}

/** A short run (up to 4 words) repeated this many times in a row is a decoder loop. */
const LOOP_REPEATS = 5;
const MAX_LOOP_WORDS = 4;
/** A whole phrase (5 to 20 words) said verbatim three times running is a loop too. */
const PHRASE_REPEATS = 3;
const MAX_PHRASE_WORDS = 20;
/** VAD segments are tight; words this close to speech still count as inside it. */
const SPEECH_PAD_MS = 200;
const LOW_CONFIDENCE = 0.4;
const MIN_SPEECH_SHARE = 0.5;

const SYMBOLS_ONLY = /^[^\p{L}\p{N}]+$/u;
const OPENERS = /^[[(*]/;
const CLOSERS = /[\])*][^\p{L}\p{N}]*$/u;

/**
 * Removes what whisper invents: sound tags ("[Music]", "(upbeat music)", "♪"), decoder loops
 * (the same word or short phrase five or more times in a row, a sentence three times) and words outside detected speech.
 */
export function dropHallucinations(
  words: readonly RawWord[],
  options: HallucinationOptions,
): RawWord[] {
  const spoken = collapseLoops(dropSoundTags(words));
  const { speech } = options;
  return speech === undefined ? spoken : spoken.filter((word) => isBackedBySpeech(word, speech));
}

function dropSoundTags(words: readonly RawWord[]): RawWord[] {
  const kept: RawWord[] = [];
  let insideTag = false;
  for (const word of words) {
    if (insideTag) {
      insideTag = !CLOSERS.test(word.text);
    } else if (OPENERS.test(word.text)) {
      insideTag = !CLOSERS.test(word.text.slice(1));
    } else if (!SYMBOLS_ONLY.test(word.text)) {
      kept.push(word);
    }
  }
  return kept;
}

function key(word: RawWord): string {
  return word.text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function collapseLoops(words: readonly RawWord[]): RawWord[] {
  const out: RawWord[] = [];
  let k = 0;
  while (k < words.length) {
    const size = loopSize(words, k);
    const keep = size === undefined ? 1 : size;
    out.push(...words.slice(k, k + keep));
    k += size === undefined ? 1 : size * countRepeats(words, k, size);
  }
  return out;
}

/** The phrase length of a loop starting at k, if one does. */
function loopSize(words: readonly RawWord[], k: number): number | undefined {
  for (let size = 1; size <= MAX_PHRASE_WORDS; size++) {
    const needed = size <= MAX_LOOP_WORDS ? LOOP_REPEATS : PHRASE_REPEATS;
    if (countRepeats(words, k, size) >= needed) {
      return size;
    }
  }
  return undefined;
}

function countRepeats(words: readonly RawWord[], k: number, size: number): number {
  const phrase = words
    .slice(k, k + size)
    .map(key)
    .join(' ');
  let repeats = 0;
  let at = k;
  while (
    at + size <= words.length &&
    words
      .slice(at, at + size)
      .map(key)
      .join(' ') === phrase
  ) {
    repeats++;
    at += size;
  }
  return repeats;
}

function isBackedBySpeech(word: RawWord, speech: readonly TimeRange[]): boolean {
  const padded = speech.map((range) => ({
    startMs: range.startMs - SPEECH_PAD_MS,
    endMs: range.endMs + SPEECH_PAD_MS,
  }));
  if (overlapMs(word, padded) === 0) {
    return false;
  }
  const length = Math.max(1, word.endMs - word.startMs);
  return word.confidence >= LOW_CONFIDENCE || overlapMs(word, speech) / length >= MIN_SPEECH_SHARE;
}

function overlapMs(word: RawWord, ranges: readonly TimeRange[]): number {
  return ranges.reduce((total, range) => {
    const overlap = Math.min(word.endMs, range.endMs) - Math.max(word.startMs, range.startMs);
    return total + Math.max(0, overlap);
  }, 0);
}
