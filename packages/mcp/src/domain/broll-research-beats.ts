import type { TranscriptWord } from '@reelsmith/schema';
import { directorLines, type DirectorLine } from './director-lines.js';
import {
  type BeatRole,
  type MustShow,
  type ResearchBeat,
  RESEARCH_GOALS,
  type SpokenNumber,
} from './broll-research.js';
import {
  bareWord,
  cleanWord,
  isContentWord,
  isGlueWord,
  isNumberWord,
  isProperNoun,
} from './word-kinds.js';

/** Words that make a line a claim someone could check. */
const CLAIM_WORDS = new Set(
  `claims claim first only proves prove launched launches opened opens released releases record
  beats beat faster cheaper bigger biggest best worst never always every entirely official
  announced leaked shows showed permit nationwide world`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

/** Common verbs a suffix rule misses. */
const VERBS = new Set(
  `open opens opened earn earns earned make makes made run runs ran show shows showed build
  builds built render renders record records place places pick picks drop drops cut cuts lean
  leans hold holds prove proves claim claims beat beats sit sat send sends grow grows win
  wins lose loses change changes shift shifts blow blown`
    .split(/\s+/u)
    .filter((word) => word !== ''),
);

const ORDINALS = new Set(['first', 'second', 'third']);

/** "15", "$5T", "hundred": not labels such as "Q4" or "RTX5090". */
function isQuantity(text: string): boolean {
  return isNumberWord(text) && !/^\p{L}+\p{Nd}/u.test(cleanWord(text));
}

function looksLikeVerb(words: readonly TranscriptWord[], k: number): boolean {
  const word = words[k];
  if (word === undefined || isGlueWord(word.text) || isProperNoun(words, k)) return false;
  const bare = bareWord(word.text);
  if (VERBS.has(bare)) return true;
  return bare.length > 5 && /(?:ed|ing)$/u.test(bare) && !isNumberWord(word.text);
}

function indexesOf(words: readonly TranscriptWord[], line: DirectorLine): number[] {
  return words.flatMap((w, k) => (w.i >= line.startWord && w.i <= line.endWord ? [k] : []));
}

/** Runs of proper nouns ("Bonafilm Group"), longest first. */
function properRuns(words: readonly TranscriptWord[], ks: readonly number[]): string[] {
  const runs: string[][] = [];
  let run: string[] = [];
  for (const k of ks) {
    if (isProperNoun(words, k)) {
      run.push(cleanWord(words[k]?.text ?? '').replace(/['’]s$/u, ''));
    } else if (run.length > 0) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length > 0) runs.push(run);
  return runs.map((r) => r.join(' ')).sort((a, b) => b.length - a.length);
}

/** The longest run of content words that are not verbs: the line's concrete thing. */
function nounRun(words: readonly TranscriptWord[], ks: readonly number[]): string {
  let best: string[] = [];
  let run: string[] = [];
  for (const k of ks) {
    const word = words[k];
    const fits = word !== undefined && isContentWord(word) && !looksLikeVerb(words, k);
    if (fits) run.push(cleanWord(word.text));
    if (!fits || k === ks.at(-1)) {
      if (run.length > best.length) best = run;
      run = [];
    }
  }
  return best.join(' ');
}

function numbersIn(words: readonly TranscriptWord[], ks: readonly number[]): SpokenNumber[] {
  return ks.flatMap((k, n) => {
    const word = words[k];
    if (word === undefined || !isQuantity(word.text)) return [];
    if (ORDINALS.has(bareWord(word.text))) return [];
    const after = ks.slice(n + 1, n + 3).map((j) => words[j]);
    const tail = after.filter((w): w is TranscriptWord => w !== undefined && isContentWord(w));
    const text = [word, ...tail].map((w) => cleanWord(w.text)).join(' ');
    return [{ text, word: word.i }];
  });
}

function mustShowOf(words: readonly TranscriptWord[], ks: readonly number[]): MustShow {
  const verbAt = ks.find((k) => looksLikeVerb(words, k));
  const proper = properRuns(words, ks)[0];
  return {
    thing: proper ?? nounRun(words, ks),
    named: proper !== undefined,
    verb: verbAt === undefined ? '' : cleanWord(words[verbAt]?.text ?? ''),
    numbers: numbersIn(words, ks),
  };
}

function roleOf(
  line: DirectorLine,
  show: MustShow,
  at: { words: readonly TranscriptWord[]; ks: readonly number[] },
): BeatRole {
  if (line.startMs < RESEARCH_GOALS.realOpeningMs) return 'hook';
  const claimWord = at.ks.some((k) => CLAIM_WORDS.has(bareWord(at.words[k]?.text ?? '')));
  return show.numbers.length > 0 || claimWord || show.named ? 'claim' : 'context';
}

/**
 * Each spoken line as a research beat: what must be on screen to prove it (the thing, the
 * verb being done, every number with its source) and whether it opens the reel, makes a
 * claim, or only sets the scene. `words` carry output times and their transcript `i`.
 */
export function researchBeats(words: readonly TranscriptWord[]): ResearchBeat[] {
  return directorLines(words).map((line, n) => {
    const ks = indexesOf(words, line);
    const mustShow = mustShowOf(words, ks);
    return {
      id: `r${String(n + 1)}`,
      startWord: line.startWord,
      endWord: line.endWord,
      startMs: line.startMs,
      endMs: line.endMs,
      text: line.text,
      role: roleOf(line, mustShow, { words, ks }),
      mustShow,
    };
  });
}
