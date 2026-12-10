/*
 * Ported from kurbaitaev/ghost-editor, scripts/takes.py (attempt scoring) and
 * references/take-selection.md (pick rules), which adapts mariagorskikh/talking-head-reel.
 * Copyright (c) 2026 kurbaitaev. Copyright (c) 2026 mariagorskikh. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified by Reelsmith: no script needed (sentences of the transcript are matched with each
 * other), fluency is scored from the transcript (fillers, restarts, pauses, completeness, unclear
 * words), no face or Gemini columns, and every pick carries plain-language reasons.
 */
import type { TimeRange, TranscriptWord } from '@reelsmith/schema';
import { findRetakes, retakeKey } from './retakes.js';
import { alignTakes } from './take-match.js';

/** One attempt at a sentence; `flaws` say why it scored lower, empty when fluent. */
export interface TakeAttempt {
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly range: TimeRange;
  readonly text: string;
  readonly score: number;
  readonly flaws: readonly string[];
}

/** Every attempt at one sentence, in time order, and which one to keep. */
export interface TakeGroup {
  readonly attempts: readonly TakeAttempt[];
  readonly keep: number;
  readonly reason: string;
}

interface Sentence {
  readonly words: readonly TranscriptWord[];
  readonly tokens: readonly string[];
}

/** A pause this long ends a sentence even without punctuation. */
const SENTENCE_GAP_MS = 1000;
const SENTENCE_END = /[.!?…。।]["')\]]*$/u;
const CLAUSE_END = /[,;:]["')\]]*$/u;
/** Whisper often runs a retry into the line before as ", and <retry>": split there too. */
const CLAUSE_JOINERS = new Set(['and', 'so', 'but', 'okay', 'ok']);
/** Two sentences are takes of one line when this many words line up from the first word… */
const MIN_MATCHED = 3;
/** …and they cover this share of the shorter one. */
const SAME_SHARE = 0.8;
const LONG_PAUSE_MS = 700;
const UNCLEAR_CONFIDENCE = 0.4;
/** A take this close to the best score counts as fluent too, so the later one wins. */
const TIE = 0.5;

/**
 * Groups repeated attempts at the same sentence anywhere in the clip and picks one per group:
 * the latest take among the most fluent (people warm up), as the take-selection rules say.
 */
export function findBestTakes(words: readonly TranscriptWord[]): TakeGroup[] {
  const sentences = sentencesOf(words);
  return groupSentences(sentences)
    .filter((group) => group.length > 1)
    .map((group) => pickTake(group, words));
}

/** Splits at sentence punctuation or a long pause. */
export function sentencesOf(words: readonly TranscriptWord[]): Sentence[] {
  const sentences: TranscriptWord[][] = [];
  let current: TranscriptWord[] = [];
  words.forEach((word, k) => {
    current.push(word);
    const next = words[k + 1];
    const gap = next === undefined ? Infinity : next.range.startMs - word.range.endMs;
    if (SENTENCE_END.test(word.text) || gap >= SENTENCE_GAP_MS || joinsClause(word, next)) {
      sentences.push(current);
      current = [];
    }
  });
  return sentences.map((group) => ({ words: group, tokens: tokensOf(group) }));
}

/** Spoken words without fillers and without the earlier take of an immediate repeat. */
function joinsClause(word: TranscriptWord, next: TranscriptWord | undefined): boolean {
  return (
    next !== undefined && CLAUSE_END.test(word.text) && CLAUSE_JOINERS.has(retakeKey(next.text))
  );
}

function tokensOf(words: readonly TranscriptWord[]): string[] {
  const spoken = words.filter((word) => !word.filler);
  const repeated = findRetakes(spoken);
  const keys = spoken
    .filter((word) => !repeated.some((r) => word.i >= r.fromIndex && word.i <= r.toIndex))
    .map((word) => retakeKey(word.text))
    .filter((key) => key !== '');
  return CLAUSE_JOINERS.has(keys[0] ?? '') ? keys.slice(1) : keys;
}

/** Matched words, when the two line up from their first (or second) words; 0 otherwise. */
export function sharedStart(a: readonly string[], b: readonly string[]): number {
  const matched = alignTakes(a, b).pairs.filter((pair) => pair.matched);
  const fromStart = (matched[0]?.a ?? Infinity) <= 1 && (matched[0]?.b ?? Infinity) <= 1;
  return fromStart ? matched.length : 0;
}

function sameLine(a: Sentence, b: Sentence): boolean {
  const shorter = Math.min(a.tokens.length, b.tokens.length);
  const matched = shorter < MIN_MATCHED ? 0 : sharedStart(a.tokens, b.tokens);
  return matched >= MIN_MATCHED && matched >= SAME_SHARE * shorter;
}

/** Connected groups of sentences that are takes of each other, in time order. */
function groupSentences(sentences: readonly Sentence[]): Sentence[][] {
  const root = sentences.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : find(root[k] ?? k));
  sentences.forEach((a, i) => {
    sentences.slice(i + 1).forEach((b, d) => {
      if (sameLine(a, b)) root[find(i + 1 + d)] = find(i);
    });
  });
  const groups = new Map<number, Sentence[]>();
  sentences.forEach((sentence, k) => {
    groups.set(find(k), [...(groups.get(find(k)) ?? []), sentence]);
  });
  return [...groups.values()];
}

function pickTake(group: readonly Sentence[], words: readonly TranscriptWord[]): TakeGroup {
  const reference = group.reduce((a, b) => (b.tokens.length > a.tokens.length ? b : a));
  const attempts = group.map((sentence) => scoreAttempt({ sentence, reference, words }));
  const best = Math.max(...attempts.map((attempt) => attempt.score));
  const keep = attempts.findLastIndex((attempt) => attempt.score >= best - TIE);
  return { attempts, keep, reason: reasonFor(attempts, keep) };
}

interface ScoreInput {
  readonly sentence: Sentence;
  readonly reference: Sentence;
  readonly words: readonly TranscriptWord[];
}

interface Flaw {
  readonly penalty: number;
  readonly text: string;
}

function scoreAttempt({ sentence, reference, words }: ScoreInput): TakeAttempt {
  const first = sentence.words[0] as TranscriptWord;
  const last = sentence.words.at(-1) as TranscriptWord;
  const flaws = [
    ...fillerFlaws(sentence.words),
    ...restartFlaws(sentence.words),
    ...pauseFlaws(sentence.words),
    ...completenessFlaws(sentence, reference),
    ...unclearFlaws(sentence.words),
  ];
  const text = words
    .slice(first.i, last.i + 1)
    .map((word) => word.text)
    .join(' ');
  return {
    fromIndex: first.i,
    toIndex: last.i,
    range: { startMs: first.range.startMs, endMs: last.range.endMs },
    text,
    score: -flaws.reduce((sum, flaw) => sum + flaw.penalty, 0),
    flaws: flaws.map((flaw) => flaw.text),
  };
}

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

function fillerFlaws(words: readonly TranscriptWord[]): Flaw[] {
  const count = words.filter((word) => word.filler).length;
  return count === 0 ? [] : [{ penalty: count, text: plural(count, 'filler') }];
}

function restartFlaws(words: readonly TranscriptWord[]): Flaw[] {
  const count = findRetakes(words.filter((word) => !word.filler)).length;
  return count === 0 ? [] : [{ penalty: 2 * count, text: plural(count, 'restart') }];
}

function pauseFlaws(words: readonly TranscriptWord[]): Flaw[] {
  return words.slice(1).flatMap((word, k) => {
    const gap = word.range.startMs - (words[k]?.range.endMs ?? word.range.startMs);
    return gap > LONG_PAUSE_MS
      ? [{ penalty: 1, text: `a ${(gap / 1000).toFixed(1)} s pause` }]
      : [];
  });
}

function completenessFlaws(sentence: Sentence, reference: Sentence): Flaw[] {
  if (sentence === reference) return [];
  const matched = sharedStart(sentence.tokens, reference.tokens);
  const share = matched / reference.tokens.length;
  if (share >= 0.9) return [];
  const text = `incomplete (${String(matched)} of ${String(reference.tokens.length)} words)`;
  return [{ penalty: 3, text }];
}

function unclearFlaws(words: readonly TranscriptWord[]): Flaw[] {
  const count = words.filter((word) => word.confidence < UNCLEAR_CONFIDENCE).length;
  return count === 0 ? [] : [{ penalty: 0.5 * count, text: plural(count, 'unclear word') }];
}

function at(attempt: TakeAttempt): string {
  return `${(attempt.range.startMs / 1000).toFixed(1)} s`;
}

function reasonFor(attempts: readonly TakeAttempt[], keep: number): string {
  const kept = attempts[keep] as TakeAttempt;
  const fluent =
    kept.flaws.length === 0 ? 'fluent' : `best of the takes (${kept.flaws.join(', ')})`;
  if (keep === attempts.length - 1) {
    return `Kept the last of ${String(attempts.length)} takes (at ${at(kept)}): ${fluent}.`;
  }
  const later = attempts
    .slice(keep + 1)
    .map((attempt) => `${at(attempt)}: ${attempt.flaws.join(', ')}`)
    .join('; ');
  return `Kept take ${String(keep + 1)} of ${String(attempts.length)} (at ${at(kept)}), ${fluent}; later takes are worse (${later}).`;
}
