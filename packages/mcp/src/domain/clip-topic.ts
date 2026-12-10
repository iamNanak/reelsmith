import type { TranscriptWord } from '@reelsmith/schema';
import { bareWord, isGlueWord } from './word-kinds.js';

/** Words that describe the request ("give me highlight clips of…"), not its topic. */
const REQUEST_WORDS = new Set(
  `give find show make cut get want need please me clip clips short shorts reel reels video
  videos moment moments highlight highlights compilation compilations part parts best top
  exciting interesting funny viral good great cool engaging section sections bit bits about
  around regarding talk talks talking says said mention mentions mentioned where`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

/** A rough stem, so "runners", "running" and "run" meet: plural and -ing/-ed endings off. */
export function stem(text: string): string {
  const bare = bareWord(text).replace(/['’]s$/u, '');
  if (bare.length > 5 && bare.endsWith('ing')) return dedouble(bare.slice(0, -3));
  if (bare.length > 4 && bare.endsWith('ed')) return dedouble(bare.slice(0, -2));
  if (bare.length > 4 && bare.endsWith('ies')) return `${bare.slice(0, -3)}y`;
  if (bare.length > 3 && bare.endsWith('s') && !bare.endsWith('ss')) return bare.slice(0, -1);
  return bare;
}

/** "runn" → "run", "stopp" → "stop". */
function dedouble(word: string): string {
  const last = word.at(-1);
  return last !== undefined && word.at(-2) === last && !'aeiou'.includes(last)
    ? word.slice(0, -1)
    : word;
}

/** The topic words of a prompt, stemmed; empty when it only asks for "exciting moments". */
export function topicKeywords(prompt: string | undefined): string[] {
  if (prompt === undefined) return [];
  const words = prompt.split(/[\s,;:/]+/u).filter((word) => word !== '');
  const kept = words.filter((word) => !isGlueWord(word) && !REQUEST_WORDS.has(bareWord(word)));
  return [...new Set(kept.map(stem).filter((word) => word.length >= 2))];
}

export interface TopicMatch {
  /** Share of the keywords heard in the span, 0–1. */
  readonly coverage: number;
  /** Which keywords were heard. */
  readonly matched: readonly string[];
  /** Word indexes that matched. */
  readonly hits: readonly number[];
}

/** How much of the prompt's topic a span of words (and any scene notes) covers. */
export function topicMatch(
  keywords: readonly string[],
  words: readonly TranscriptWord[],
  notes: readonly string[] = [],
): TopicMatch {
  if (keywords.length === 0) return { coverage: 0, matched: [], hits: [] };
  const wanted = new Set(keywords);
  const hits = words.filter((word) => wanted.has(stem(word.text))).map((word) => word.i);
  const heard = new Set(words.map((word) => stem(word.text)));
  for (const note of notes) note.split(/\s+/u).forEach((word) => heard.add(stem(word)));
  const matched = keywords.filter((keyword) => heard.has(keyword));
  return { coverage: matched.length / keywords.length, matched, hits };
}
