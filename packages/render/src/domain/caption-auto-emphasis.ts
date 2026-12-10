// Ported from 0xpratzyy/subtle (scripts/emphasis.py, rule_picks), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.
import {
  guessToken,
  namesIn,
  scoreToken,
  stem,
  type EmphasisReason,
  type Score,
  type ScoredToken,
} from './caption-emphasis-score.js';
import type { CaptionUnit } from './caption-units.js';

/**
 * One highlighted word per caption page, picked by rules so it can be explained: a number or
 * amount first, then a proper name, then a contrast word; never a filler or a function word.
 * A page that already has a hand-picked emphasis keeps it and gets nothing more. After two
 * pages with nothing certain, a long content word (best at a sentence end) is a guess.
 */
export interface EmphasisPick {
  /** The page, in page order. */
  readonly page: number;
  /** The unit's first transcript word, which identifies it. */
  readonly word: number;
  readonly text: string;
  readonly reason: EmphasisReason;
}

export interface PickInput {
  /** Each page's units in reading order. */
  readonly pages: readonly (readonly CaptionUnit[])[];
  /** Transcript words analysis marked as fillers. */
  readonly fillers?: ReadonlySet<number>;
}

/** Below this a word is not certain enough to highlight. */
const MIN_SCORE = 5;
/** A guess needs a word of about 8 letters, or 6 at a sentence end. */
const MIN_GUESS = 4;
/** Pages in a row with nothing certain before a guess is made. */
const QUIET_PAGES = 2;

interface Token extends ScoredToken {
  readonly unit: CaptionUnit;
  readonly page: number;
}

function tokensOf(input: PickInput): Token[] {
  const fillers = input.fillers ?? new Set<number>();
  return input.pages.flatMap((units, page) =>
    units.flatMap((unit) => {
      const filler = unit.words.some((word) => fillers.has(word));
      return unit.text.split(/\s+/u).map((text) => ({ text, filler, unit, page }));
    }),
  );
}

interface Candidate extends Score {
  readonly token: Token;
}

/** The best of the candidates: highest score, then the earliest. */
function best(candidates: readonly Candidate[]): Candidate | undefined {
  return candidates.reduce<Candidate | undefined>(
    (top, next) => (top === undefined || next.score > top.score ? next : top),
    undefined,
  );
}

interface Run {
  readonly tokens: readonly Token[];
  readonly names: ReadonlySet<string>;
  /** Highlights so far per word stem: the third "India" is not news any more. */
  readonly seen: Map<string, number>;
  quiet: number;
}

function certain(run: Run, page: readonly Token[]): Candidate | undefined {
  const { tokens, names, seen } = run;
  const scored = page.flatMap((token) => {
    const score = scoreToken(tokens, tokens.indexOf(token), names);
    if (score === undefined) return [];
    const isNumber = score.score >= 9;
    const repeat = isNumber ? 0 : 2 * (seen.get(stem(token.text)) ?? 0);
    const kept = score.score - repeat;
    return kept >= MIN_SCORE ? [{ ...score, score: kept, token }] : [];
  });
  return best(scored);
}

function guess(run: Run, page: readonly Token[]): Candidate | undefined {
  if (run.quiet < QUIET_PAGES) return undefined;
  const guesses = page.flatMap((token) => {
    const score = guessToken(token);
    const fresh = !run.seen.has(stem(token.text));
    return score !== undefined && score.score >= MIN_GUESS && fresh ? [{ ...score, token }] : [];
  });
  return best(guesses);
}

/** Counts a page's highlighted words (by text) and how many pages had none. */
function note(run: Run, lit: readonly string[]): void {
  for (const text of lit) run.seen.set(stem(text), (run.seen.get(stem(text)) ?? 0) + 1);
  run.quiet = lit.length > 0 ? 0 : run.quiet + 1;
}

function pickPage(run: Run, units: readonly CaptionUnit[], page: number): EmphasisPick[] {
  const manual = units.filter((unit) => unit.emphasis).map((unit) => unit.text);
  if (manual.length > 0) {
    note(run, manual);
    return [];
  }
  const tokens = run.tokens.filter((token) => token.page === page);
  const pick = certain(run, tokens) ?? guess(run, tokens);
  const word = pick?.token.unit.words[0];
  if (pick === undefined || word === undefined) {
    note(run, []);
    return [];
  }
  note(run, [pick.token.text]);
  return [{ page, word, text: pick.token.unit.text, reason: pick.reason }];
}

/** The highlight picks, page by page; pages with a hand-picked emphasis get none. */
export function pickEmphasis(input: PickInput): EmphasisPick[] {
  const tokens = tokensOf(input);
  const run: Run = { tokens, names: namesIn(tokens), seen: new Map(), quiet: 1 };
  return input.pages.flatMap((units, page) => pickPage(run, units, page));
}

/** The units with each pick's unit emphasised; every other unit as it was (same object). */
export function withPicks(
  units: readonly CaptionUnit[],
  picks: readonly EmphasisPick[],
): CaptionUnit[] {
  const picked = new Set(picks.map((pick) => pick.word));
  return units.map((unit) =>
    picked.has(unit.words[0] ?? -1) && !unit.emphasis ? { ...unit, emphasis: true } : unit,
  );
}
