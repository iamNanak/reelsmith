/**
 * Finds where the speaker reads a card's words aloud: a tolerant local alignment of the spoken
 * words against the card's words (case, punctuation, "1.41" vs "1,41", plurals, one-letter
 * slips, a skipped or extra word). Pure and deterministic.
 */

/** A word as heard, in ms from the visual's start. */
export interface HeardWord {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** A card word the speaker reads, with when it is heard. */
export interface WordMatch {
  /** Index into the card's words. */
  readonly word: number;
  readonly startMs: number;
  readonly endMs: number;
}

const STOPWORDS = new Set(
  'a an and are as at be but by for from has have in is it its of on or so that the this to was were with'.split(
    ' ',
  ),
);

const MATCH = 2;
const WEAK_MATCH = 0.5;
const SLIP = -1;
/** One content word, or a stopword with a content word. */
const LEAST_SCORE = 2;
const MAX_RUNS = 3;

/** Letters and digits only, lower case, accents dropped: "US$210,000." → "us210000". */
export function wordKey(raw: string): string {
  return raw
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const tailA = a.slice(i + (a.length >= b.length ? 1 : 0));
  const tailB = b.slice(i + (b.length >= a.length ? 1 : 0));
  return tailA === tailB;
}

/** Two keys that name the same word as heard and as written. */
export function sameWord(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  if (a === b) return true;
  const digitsA = a.replace(/\D/gu, '');
  if (digitsA.length >= 2 && digitsA === b.replace(/\D/gu, '')) return true;
  if (/\d/u.test(a) || /\d/u.test(b)) return false;
  return Math.min(a.length, b.length) >= 4 && oneEditApart(a, b);
}

function matchScore(key: string): number {
  return STOPWORDS.has(key) ? WEAK_MATCH : MATCH;
}

interface Grid {
  readonly score: Float64Array;
  readonly cols: number;
}

/** Smith–Waterman scores; `blocked` words (already matched) never match again. */
function scoreGrid(spoken: readonly string[], card: readonly string[], blocked: Blocked): Grid {
  const cols = card.length + 1;
  const score = new Float64Array((spoken.length + 1) * cols);
  for (let s = 1; s <= spoken.length; s += 1) {
    for (let c = 1; c <= card.length; c += 1) {
      const pair = pairScore({ spoken, card, blocked }, s - 1, c - 1);
      const diagonal = (score[(s - 1) * cols + c - 1] ?? 0) + pair;
      const up = (score[(s - 1) * cols + c] ?? 0) + SLIP;
      const left = (score[s * cols + c - 1] ?? 0) + SLIP;
      score[s * cols + c] = Math.max(0, diagonal, up, left);
    }
  }
  return { score, cols };
}

interface Blocked {
  readonly spoken: ReadonlySet<number>;
  readonly card: ReadonlySet<number>;
}

interface Pair {
  readonly spoken: readonly string[];
  readonly card: readonly string[];
  readonly blocked: Blocked;
}

function pairScore(p: Pair, s: number, c: number): number {
  if (p.blocked.spoken.has(s) || p.blocked.card.has(c)) return SLIP * 4;
  const a = p.spoken[s] ?? '';
  return sameWord(a, p.card[c] ?? '') ? matchScore(a) : SLIP;
}

/** The best cell, earliest on a tie so the result never depends on iteration quirks. */
function bestCell(grid: Grid): { s: number; c: number; score: number } {
  let best = { s: 0, c: 0, score: 0 };
  grid.score.forEach((value, index) => {
    if (value > best.score)
      best = { s: Math.floor(index / grid.cols), c: index % grid.cols, score: value };
  });
  return best;
}

/** Walks back from the best cell, keeping the spoken→card pairs that are the same word. */
function traceBack(p: Pair, grid: Grid, from: { s: number; c: number }): [number, number][] {
  const pairs: [number, number][] = [];
  let { s, c } = from;
  const at = (i: number, j: number) => grid.score[i * grid.cols + j] ?? 0;
  while (s > 0 && c > 0 && at(s, c) > 0) {
    const here = at(s, c);
    if (here === at(s - 1, c - 1) + pairScore(p, s - 1, c - 1)) {
      if (pairScore(p, s - 1, c - 1) > 0) pairs.push([s - 1, c - 1]);
      s -= 1;
      c -= 1;
    } else if (here === at(s - 1, c) + SLIP) s -= 1;
    else c -= 1;
  }
  return pairs.reverse();
}

/** Spoken→card index pairs, best run first, at most MAX_RUNS runs that each score enough. */
function alignRuns(spoken: readonly string[], card: readonly string[]): [number, number][][] {
  const blocked = { spoken: new Set<number>(), card: new Set<number>() };
  const runs: [number, number][][] = [];
  while (runs.length < MAX_RUNS) {
    const grid = scoreGrid(spoken, card, blocked);
    const best = bestCell(grid);
    if (best.score < LEAST_SCORE) break;
    const pairs = traceBack({ spoken, card, blocked }, grid, best);
    if (pairs.length === 0) break;
    for (const [s, c] of pairs) {
      blocked.spoken.add(s);
      blocked.card.add(c);
    }
    runs.push(pairs);
  }
  return runs;
}

/** Card words inside a run that the speaker skipped grow in the gap between their neighbours. */
function fillRun(pairs: readonly [number, number][], heard: readonly HeardWord[]): WordMatch[] {
  const out: WordMatch[] = [];
  pairs.forEach(([s, c]) => {
    const word = heard[s];
    if (word === undefined) return;
    const previous = out.at(-1);
    if (previous !== undefined) {
      for (let skipped = previous.word + 1; skipped < c; skipped += 1)
        out.push({ word: skipped, startMs: previous.endMs, endMs: word.startMs });
    }
    out.push({ word: c, startMs: word.startMs, endMs: Math.max(word.endMs, word.startMs) });
  });
  return out;
}

/**
 * The card words the speaker reads, each with when it is heard, in card order. Empty when
 * nothing read aloud matches well enough (one content word at least).
 */
export function matchSpoken(
  cardWords: readonly string[],
  heard: readonly HeardWord[],
): WordMatch[] {
  const runs = alignRuns(
    heard.map((w) => wordKey(w.text)),
    cardWords.map(wordKey),
  );
  return runs.flatMap((pairs) => fillRun(pairs, heard)).sort((a, b) => a.word - b.word);
}
