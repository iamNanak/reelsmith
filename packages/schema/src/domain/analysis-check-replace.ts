import type { TranscriptWord } from './analysis.js';
import type { Captions } from './caption.js';
import { scanReplacements, type ReplaceMatch } from './caption-replace.js';
import type { PlanIssue } from './issues.js';

export interface CaptionReplaceInput {
  readonly captions: Captions;
  /** The transcript words that survive the cuts, in order (buildTimeline's words). */
  readonly kept: readonly TranscriptWord[];
}

function rulePath(rule: number): string {
  return `captions.replace[${String(rule)}]`;
}

function spanOf(input: CaptionReplaceInput, match: ReplaceMatch): readonly TranscriptWord[] {
  return input.kept.slice(match.start, match.start + match.length);
}

function wordsOf(input: CaptionReplaceInput, match: ReplaceMatch): string {
  const span = spanOf(input, match);
  const first = String(span[0]?.i ?? 0);
  const last = String(span.at(-1)?.i ?? 0);
  const where = first === last ? `word ${first}` : `words ${first}–${last}`;
  return `"${span.map((word) => word.text).join(' ')}" (${where})`;
}

/** One issue per rule: the first place it happened is enough to find and fix it. */
function firstPerRule<T extends { readonly rule: number }>(items: readonly T[]): T[] {
  return items.filter((item, i) => items.findIndex((other) => other.rule === item.rule) === i);
}

function noMatch(captions: Captions, matched: ReadonlySet<number>): PlanIssue[] {
  return captions.replace.flatMap((rule, i) =>
    matched.has(i)
      ? []
      : [
          {
            severity: 'warning' as const,
            code: 'REPLACE_NO_MATCH',
            path: `${rulePath(i)}.from`,
            message: `"${rule.from}" matches none of the kept words, so this rule changes nothing.`,
            hint: 'Write `from` as the transcript spells it, word for word (case and edge punctuation do not matter, e.g. "3D -printed"), and check those words are not cut.',
          },
        ],
  );
}

function skipped(input: CaptionReplaceInput, matches: readonly ReplaceMatch[]): PlanIssue[] {
  const overridden = new Set(input.captions.overrides.map((override) => override.word));
  return firstPerRule(matches).map((match) => {
    const blocking = spanOf(input, match)
      .filter((word) => overridden.has(word.i))
      .map((word) => `word ${String(word.i)}`);
    return {
      severity: 'warning',
      code: 'REPLACE_SKIPPED_OVERRIDE',
      path: rulePath(match.rule),
      message: `${wordsOf(input, match)} is not replaced: ${blocking.join(', ')} has a caption override, and overrides win.`,
      hint: 'Remove that override to use this rule there, or keep it if the override is the fix you want.',
    } satisfies PlanIssue;
  });
}

function overlaps(input: CaptionReplaceInput, found: ReturnType<typeof scanReplacements>) {
  const losers = firstPerRule(
    found.overlaps.map((overlap) => ({ ...overlap, rule: overlap.loser.rule })),
  );
  return losers.map(({ loser, winner }): PlanIssue => ({
    severity: 'warning',
    code: 'REPLACE_OVERLAP',
    path: rulePath(loser.rule),
    message: `This rule and ${rulePath(winner.rule)} both match at ${wordsOf(input, loser)}; ${rulePath(winner.rule)} wins (the longest match wins, then the first listed).`,
    hint: 'Make the rules cover different words, or merge them into one rule.',
  }));
}

/** REPLACE_NO_MATCH, REPLACE_SKIPPED_OVERRIDE and REPLACE_OVERLAP for `captions.replace`. */
export function checkCaptionReplace(input: CaptionReplaceInput): PlanIssue[] {
  const { captions, kept } = input;
  if (captions.replace.length === 0) return [];
  const found = scanReplacements({
    words: kept,
    rules: captions.replace,
    overridden: new Set(captions.overrides.map((override) => override.word)),
  });
  return [
    ...noMatch(captions, found.matched),
    ...skipped(input, found.skipped),
    ...overlaps(input, found),
  ];
}
