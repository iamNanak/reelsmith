import type { TranscriptWord } from '@reelsmith/schema';
import {
  bareWord,
  cleanWord,
  endsSentence,
  isContentWord,
  isGlueWord,
  isNumberWord,
  isProperNoun,
} from './word-kinds.js';

/** Why a word is a featured-word candidate, strongest first. */
export type CandidateKind = 'number' | 'name' | 'stressed' | 'content';

export interface FeaturedCandidate {
  readonly i: number;
  readonly text: string;
  readonly kind: CandidateKind;
}

/** A stretch of about 4–6 s of speech: one featured cue fits each. */
export interface BeatHint {
  readonly startMs: number;
  readonly endMs: number;
  readonly firstWord: number;
  readonly lastWord: number;
  readonly candidates: readonly FeaturedCandidate[];
}

/** Low-confidence words that look like a misheard name, with the other places it is said. */
export interface MisheardHint {
  readonly words: readonly number[];
  readonly text: string;
  readonly confidence: number;
  readonly alsoAt: readonly number[];
}

const BEAT_MIN_MS = 4_000;
const BEAT_MAX_MS = 6_000;
const CANDIDATES_PER_BEAT = 3;
const NAME_CONFIDENCE = 0.7;
const WORD_CONFIDENCE = 0.6;
const KIND_SCORE: Record<CandidateKind, number> = { number: 4, name: 3, stressed: 2, content: 1 };

function kindOf(words: readonly TranscriptWord[], index: number): CandidateKind | undefined {
  const word = words[index];
  if (word === undefined || !isContentWord(word)) return undefined;
  if (isNumberWord(word.text)) return 'number';
  if (isProperNoun(words, index)) return 'name';
  return endsSentence(word.text) ? 'stressed' : 'content';
}

function score(candidate: FeaturedCandidate): number {
  return KIND_SCORE[candidate.kind] + Math.min(bareWord(candidate.text).length, 10) / 20;
}

function beatCandidates(words: readonly TranscriptWord[], from: number, to: number) {
  const found: FeaturedCandidate[] = [];
  for (let i = from; i <= to; i++) {
    const kind = kindOf(words, i);
    const word = words[i];
    if (kind !== undefined && word !== undefined)
      found.push({ i: word.i, text: cleanWord(word.text), kind });
  }
  return found.sort((a, b) => score(b) - score(a)).slice(0, CANDIDATES_PER_BEAT);
}

function beatEnds(words: readonly TranscriptWord[], start: number, index: number): boolean {
  const first = words[start];
  const word = words[index];
  if (first === undefined || word === undefined) return true;
  const span = word.range.endMs - first.range.startMs;
  return (span >= BEAT_MIN_MS && endsSentence(word.text)) || span >= BEAT_MAX_MS;
}

/** Splits the speech into beats of about 4–6 s (at sentence ends where it can). */
export function beatHints(words: readonly TranscriptWord[]): BeatHint[] {
  const beats: BeatHint[] = [];
  let start = 0;
  words.forEach((word, index) => {
    if (index !== words.length - 1 && !beatEnds(words, start, index)) return;
    const first = words[start];
    if (first === undefined) return;
    beats.push({
      startMs: first.range.startMs,
      endMs: word.range.endMs,
      firstWord: first.i,
      lastWord: word.i,
      candidates: beatCandidates(words, start, index),
    });
    start = index + 1;
  });
  return beats;
}

/** Caption emphasis worth having: every number, plus the best word of each beat. */
export function emphasisHints(words: readonly TranscriptWord[], beats: readonly BeatHint[]) {
  const picked = new Set<number>();
  for (const beat of beats) {
    const best = beat.candidates[0];
    if (best !== undefined) picked.add(best.i);
  }
  words.forEach((word, index) => {
    const kind = kindOf(words, index);
    if (kind === 'number') picked.add(word.i);
  });
  return [...picked].sort((a, b) => a - b);
}

function isMisheardSeed(words: readonly TranscriptWord[], index: number): boolean {
  const word = words[index];
  if (word === undefined || word.filler || isGlueWord(word.text)) return false;
  const named = /^\p{Lu}/u.test(word.text) && index > 0;
  return word.confidence < (named ? NAME_CONFIDENCE : WORD_CONFIDENCE);
}

/** Grows a seed through the capitalised words around it ("Xing" → "San Xing Dwe"). */
function nameSpan(words: readonly TranscriptWord[], seed: number): [number, number] {
  let from = seed;
  let to = seed;
  while (isProperNoun(words, from - 1) && !endsSentence(words[from - 1]?.text ?? '.')) from--;
  while (!endsSentence(words[to]?.text ?? '.') && isProperNoun(words, to + 1)) to++;
  return [from, to];
}

function phraseKey(words: readonly TranscriptWord[], from: number, to: number): string {
  return words
    .slice(from, to + 1)
    .map((word) => bareWord(word.text).replace(/['’]s$/u, ''))
    .join(' ');
}

function repeatsOf(words: readonly TranscriptWord[], span: [number, number]): number[] {
  const [from, to] = span;
  const key = phraseKey(words, from, to);
  const length = to - from;
  return words.flatMap((word, start) =>
    start !== from && phraseKey(words, start, start + length) === key ? [word.i] : [],
  );
}

/** Words whisper was unsure of that look like names: fix them with `captions.replace`. */
export function misheardHints(words: readonly TranscriptWord[]): MisheardHint[] {
  const hints: MisheardHint[] = [];
  const seen = new Set<number>();
  words.forEach((word, index) => {
    if (seen.has(word.i) || !isMisheardSeed(words, index)) return;
    const span = nameSpan(words, index);
    const indexes = words.slice(span[0], span[1] + 1).map((word) => word.i);
    const alsoAt = repeatsOf(words, span);
    [...indexes, ...alsoAt].forEach((i) => seen.add(i));
    hints.push({
      words: indexes,
      text: words
        .slice(span[0], span[1] + 1)
        .map((word) => cleanWord(word.text))
        .join(' '),
      confidence: Math.min(...words.slice(span[0], span[1] + 1).map((word) => word.confidence)),
      alsoAt,
    });
  });
  return hints;
}
