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

/** A line worth a picture: the words it covers and what to search for. */
export interface BrollMoment {
  readonly startWord: number;
  readonly endWord: number;
  /** The words as spoken. */
  readonly text: string;
  /** Search words for a picture, e.g. "Sanxingdui" or "big screen". */
  readonly query: string;
  readonly reason: string;
}

export interface BrollMomentOptions {
  /** Moments wanted; 3–6 suit a reel. */
  readonly max: number;
  /** Word index ranges already used (other visuals, cut words): no moment overlaps them. */
  readonly avoid?: readonly { readonly startWord: number; readonly endWord: number }[];
  /** captions.replace rules: misheard names are fixed in the search words too. */
  readonly replace?: readonly { readonly from: string; readonly to: string }[];
}

/** No picture covers the hook's first 2 s (plus the visual's 200 ms lead-in). */
const HOOK_CLEAR_MS = 2_200;
/** Pictures at least this far apart, start to start, so the speaker stays the reel. */
const MIN_GAP_MS = 4_000;
const SHORTEST_MS = 1_500;
const LONGEST_MS = 3_500;

/** Words that lead into a thing worth showing: "the big screen", "in cinemas". */
const LEAD_INS = new Set(
  'a an the its their his her our your every each this these those in into across on at from of to with'.split(
    ' ',
  ),
);
/** Nouns no picture can show. */
const ABSTRACT = new Set(
  'thing things way ways time times lot kind part fact point reason idea something everything nothing anything one ones people'.split(
    ' ',
  ),
);

interface Phrase {
  readonly start: number;
  readonly end: number;
  readonly score: number;
  readonly reason: string;
}

function pictureWord(word: TranscriptWord | undefined): word is TranscriptWord {
  if (word === undefined || !isContentWord(word) || isNumberWord(word.text)) return false;
  return !ABSTRACT.has(bareWord(word.text));
}

/** "proves" after "permit" is a verb, not a second noun ("image references" is lost too). */
function verbLike(first: TranscriptWord, second: TranscriptWord): boolean {
  return /[^s]s$/u.test(bareWord(second.text)) && !/s$/u.test(bareWord(first.text));
}

/** Hyphenated describing words ("AI-generated") are capitalised but are not names. */
const DESCRIBING = /-\p{Ll}/u;

/** "AI-generated" describes; a two-letter "AI" or "TV" is rarely a thing a photo can show. */
function nameStart(words: readonly TranscriptWord[], i: number): boolean {
  if (!isProperNoun(words, i) || isProperNoun(words, i - 1)) return false;
  const text = words[i]?.text ?? '';
  return !DESCRIBING.test(text) && bareWord(text).replace(/'s$/u, '').length > 2;
}

/** A run of capitalised words that do not start sentences: "San Xing Dwe", "Bona Film Group". */
function nameAt(words: readonly TranscriptWord[], i: number): Phrase | undefined {
  if (!nameStart(words, i)) return undefined;
  let end = i;
  while (isProperNoun(words, end + 1) && !endsSentence(words[end]?.text ?? '.')) end += 1;
  return { start: i, end, score: 4 + (end - i), reason: 'a name' };
}

function isLeadIn(words: readonly TranscriptWord[], i: number): boolean {
  const lead = words[i];
  if (lead === undefined || endsSentence(lead.text)) return false;
  return LEAD_INS.has(bareWord(lead.text)) && !isProperNoun(words, i + 1);
}

/** True when the word after `end` may join the phrase (and the phrase is still short). */
function canGrow(words: readonly TranscriptWord[], start: number, end: number): boolean {
  const next = words[end + 1];
  const last = words[end];
  if (end - start >= 2 || !pictureWord(next) || last === undefined) return false;
  if (end > start && endsSentence(last.text)) return false;
  return end === start || !verbLike(last, next);
}

/** A lead-in word, then up to two content words: "the big screen" → "big screen". */
function thingAfter(words: readonly TranscriptWord[], i: number): Phrase | undefined {
  if (!isLeadIn(words, i)) return undefined;
  let end = i;
  while (canGrow(words, i, end)) end += 1;
  if (end === i) return undefined;
  return { start: i + 1, end, score: 1 + (end - i), reason: 'a thing you can show' };
}

function phrases(words: readonly TranscriptWord[]): Phrase[] {
  return words.flatMap((_, i) =>
    [nameAt(words, i), thingAfter(words, i)].filter((p) => p !== undefined),
  );
}

/** The phrase's words, stretched forward in its sentence to about 1.5–3.5 s on screen. */
function span(words: readonly TranscriptWord[], phrase: Phrase): { start: number; end: number } {
  const startMs = words[phrase.start]?.range.startMs ?? 0;
  let end = phrase.end;
  while (!endsSentence(words[end]?.text ?? '.')) {
    const next = words[end + 1];
    if (next === undefined || next.range.endMs - startMs > LONGEST_MS) break;
    end += 1;
    if (next.range.endMs - startMs >= SHORTEST_MS && !isGlueWord(next.text)) break;
  }
  return { start: phrase.start, end };
}

function applyReplace(text: string, rules: BrollMomentOptions['replace']): string {
  return (rules ?? []).reduce((out, rule) => {
    const escaped = rule.from.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return out.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'giu'), rule.to);
  }, text);
}

function wordsText(words: readonly TranscriptWord[], start: number, end: number): string {
  return words
    .slice(start, end + 1)
    .map((word) => cleanWord(word.text))
    .join(' ');
}

/** The search words: misheard names fixed, no possessive ("Vidu's" → "Vidu"). */
function searchWords(
  words: readonly TranscriptWord[],
  phrase: Phrase,
  options: BrollMomentOptions,
) {
  const text = applyReplace(wordsText(words, phrase.start, phrase.end), options.replace);
  return text.replace(/['’]s$/u, '');
}

/** A name or a concrete thing in the words, at array positions, with its search words. */
export interface PicturePhrase {
  readonly start: number;
  readonly end: number;
  readonly query: string;
  readonly kind: 'name' | 'thing';
}

/** Every name and concrete thing found by the same rules as findBrollMoments, in word order. */
export function picturePhrases(
  words: readonly TranscriptWord[],
  options: Pick<BrollMomentOptions, 'replace'> = {},
): PicturePhrase[] {
  return phrases(words)
    .sort((a, b) => a.start - b.start)
    .map((p) => ({
      start: p.start,
      end: p.end,
      query: searchWords(words, p, { max: 0, ...options }),
      kind: p.reason === 'a name' ? ('name' as const) : ('thing' as const),
    }));
}

function overlaps(a: { start: number; end: number }, b: { startWord: number; endWord: number }) {
  return a.start <= b.endWord && b.startWord <= a.end;
}

/**
 * Lines that a matching picture would lift, found by plain rules: names, then concrete things
 * after "the", "in", "every"... Best first by score, at least 4 s apart, never in the hook's
 * first 2 s, never over `avoid`; returned in time order.
 */
export function findBrollMoments(
  words: readonly TranscriptWord[],
  options: BrollMomentOptions,
): BrollMoment[] {
  const ranked = phrases(words).sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen: BrollMoment[] = [];
  for (const phrase of ranked) {
    if (chosen.length >= options.max) break;
    const at = words[phrase.start]?.range.startMs ?? 0;
    const range = span(words, phrase);
    if (at < HOOK_CLEAR_MS || (options.avoid ?? []).some((a) => overlaps(range, a))) continue;
    const query = searchWords(words, phrase, options);
    const near = (m: BrollMoment) =>
      Math.abs((words[m.startWord]?.range.startMs ?? 0) - at) < MIN_GAP_MS;
    if (chosen.some((m) => near(m) || m.query.toLowerCase() === query.toLowerCase())) continue;
    const text = wordsText(words, range.start, range.end);
    chosen.push({ startWord: range.start, endWord: range.end, text, query, reason: phrase.reason });
  }
  return chosen.sort((a, b) => a.startWord - b.startWord);
}
