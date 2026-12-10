// Ported from 0xpratzyy/subtle (scripts/emphasis.py, number_kind, classify, guess_score), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.
import { graphemeCount } from './scripts.js';
import {
  CONTRAST_WORDS,
  COUNT_WORDS,
  DULL_WORDS,
  FILLER_WORDS,
  NOT_NAMES,
  STOP_WORDS,
} from './caption-emphasis-lexicon.js';

/** Why a word was highlighted, best first. */
export type EmphasisReason =
  | 'price'
  | 'percentage'
  | 'year'
  | 'number'
  | 'acronym'
  | 'name'
  | 'contrast word'
  | 'count'
  | 'punchline'
  | 'key word';

/** One spoken word of a caption, as the scorer reads it. */
export interface ScoredToken {
  readonly text: string;
  /** A filler by the transcript (analysis marks them). */
  readonly filler: boolean;
}

export interface Score {
  readonly score: number;
  readonly reason: EmphasisReason;
}

const NUMBER_SCORES: Readonly<Record<string, number>> = {
  price: 10,
  percentage: 9.6,
  year: 9.2,
  number: 9,
};

const OPENERS = /^["'“‘(«¿¡]+/u;
const SENTENCE_END = /[.!?…।]["')\]”’]*$/u;

/** Lower-case letters, digits and apostrophes only. */
export function bare(text: string): string {
  return text.replace(/[^\p{L}\p{M}\p{N}']+/gu, '').toLowerCase();
}

/** A name's stem: "India's" counts as "india". */
export function stem(text: string): string {
  const plain = bare(text);
  return plain.endsWith("'s") ? plain.slice(0, -2) : plain;
}

export function endsSentence(text: string): boolean {
  return SENTENCE_END.test(text);
}

/** 'price', 'percentage', 'year' or 'number' for a word with digits or a currency sign. */
export function numberKind(text: string): EmphasisReason | undefined {
  const core = text.replace(/^[^\p{L}\p{N}$₹€£]+/u, '').replace(/[^\p{L}\p{N}%]+$/u, '');
  if (/[$₹€£]/u.test(core)) return 'price';
  // "Q4" and "iPhone15" are names, not numbers; "100-minute" and "5x" start with the digits.
  if (!/^\d/u.test(core)) return undefined;
  if (core.endsWith('%')) return 'percentage';
  return /^(?:1[5-9]|20)\d\d$/u.test(core) ? 'year' : 'number';
}

function capitalised(text: string): boolean {
  const first = text.replace(OPENERS, '').slice(0, 1);
  return first !== '' && first !== first.toLowerCase() && first === first.toUpperCase();
}

/** Whether the word at `at` starts a sentence (its capital is then not a name's). */
export function startsSentence(tokens: readonly ScoredToken[], at: number): boolean {
  const previous = tokens[at - 1];
  return previous === undefined || endsSentence(previous.text);
}

/**
 * Capitalised words in the middle of a sentence are names; the same word at a sentence start
 * then counts too.
 */
export function namesIn(tokens: readonly ScoredToken[]): ReadonlySet<string> {
  const names = new Set<string>();
  tokens.forEach((token, at) => {
    const plain = bare(token.text);
    const word = !NOT_NAMES.has(plain) && !STOP_WORDS.has(plain) && plain.length > 1;
    if (word && capitalised(token.text) && !startsSentence(tokens, at)) names.add(stem(token.text));
  });
  return names;
}

function nameScore(tokens: readonly ScoredToken[], at: number, names: ReadonlySet<string>) {
  const text = tokens[at]?.text ?? '';
  const plain = bare(text);
  if (NOT_NAMES.has(plain) || plain.length < 2) return undefined;
  const letters = text.replace(/[^A-Za-z]/gu, '');
  if (letters.length >= 2 && letters === letters.toUpperCase()) {
    return { score: 7.5, reason: 'acronym' } as const;
  }
  const named = capitalised(text) && (!startsSentence(tokens, at) || names.has(stem(text)));
  return named ? ({ score: 7, reason: 'name' } as const) : undefined;
}

/** Fillers and empty tokens are never highlighted. */
function silent(token: ScoredToken | undefined): token is undefined {
  if (token === undefined) return true;
  const plain = bare(token.text);
  return plain === '' || token.filler || FILLER_WORDS.has(plain);
}

/** A word's highlight score and why; undefined for a word that is never highlighted. */
export function scoreToken(
  tokens: readonly ScoredToken[],
  at: number,
  names: ReadonlySet<string>,
): Score | undefined {
  const token = tokens[at];
  if (silent(token)) return undefined;
  const kind = numberKind(token.text);
  if (kind !== undefined) return { score: NUMBER_SCORES[kind] ?? 9, reason: kind };
  const plain = bare(token.text);
  const contrast = CONTRAST_WORDS.has(plain);
  if (STOP_WORDS.has(plain) && !contrast) return undefined;
  const name = nameScore(tokens, at, names);
  if (name !== undefined) return name;
  if (contrast) return { score: 6, reason: 'contrast word' };
  return COUNT_WORDS.has(plain) ? { score: 5.5, reason: 'count' } : undefined;
}

/** The fallback for a stretch with nothing certain: a long content word, a sentence's last best. */
export function guessToken(token: ScoredToken): Score | undefined {
  const plain = bare(token.text);
  const dull = STOP_WORDS.has(plain) || DULL_WORDS.has(plain) || FILLER_WORDS.has(plain);
  const length = graphemeCount(plain);
  if (token.filler || dull || length < 4) return undefined;
  const last = endsSentence(token.text);
  const score = Math.min(length, 10) / 2 + (last ? 1 : 0);
  return { score, reason: last ? 'punchline' : 'key word' };
}
