import { EMOJI_TABLE, type EmojiRow } from './emoji-keywords.js';
import { normalizeWord } from './spoken-numbers.js';

/** The part of a timeline word emoji picking needs. */
export interface EmojiWord {
  readonly i: number;
  readonly text: string;
  readonly emphasis?: boolean;
  readonly output: { readonly startMs: number; readonly endMs: number };
}

/** One emoji pop: shown from the start of word `word`, at output ms `atMs`. */
export interface EmojiPop {
  readonly word: number;
  readonly atMs: number;
  /** Noto code point(s), e.g. `1f525`. */
  readonly emoji: string;
}

/** The agent's say: a word gets this emoji, or (null) never gets one. */
export interface EmojiOverride {
  readonly word: number;
  readonly emoji: string | null;
}

export interface EmojiPickOptions {
  /** At most one pop per this many ms (default EMOJI_MIN_GAP_MS). */
  readonly minGapMs?: number;
  readonly overrides?: readonly EmojiOverride[];
}

/** One pop per 5 s at most: inside the 4–6 s a reel can take before emojis become noise. */
export const EMOJI_MIN_GAP_MS = 5000;

const BY_WORD = new Map<string, EmojiRow>(
  EMOJI_TABLE.flatMap((row) => row.words.map((word) => [word, row] as const)),
);
const MONEY = EMOJI_TABLE.find((row) => row.emoji === '1f4b0');
const CHART = EMOJI_TABLE.find((row) => row.emoji === '1f4c8');

/** The table row for a spoken word: exact, then without a possessive or plural s. */
export function emojiRowFor(text: string): EmojiRow | undefined {
  if (/[$₹€£]\s*\d|\d\s*[$₹€£]/u.test(text)) return MONEY;
  if (/\d\s*%/u.test(text)) return CHART;
  const word = normalizeWord(text).replace(/['’]s$/u, '');
  return BY_WORD.get(word) ?? (word.endsWith('s') ? BY_WORD.get(word.slice(0, -1)) : undefined);
}

/**
 * `🔥`, `1f525`, `U+1F525` or `emoji_u1f525` → `1f525`; undefined when it is not an emoji code.
 * FE0F (the emoji presentation selector) is dropped, as in the Noto file names.
 */
export function emojiCode(input: string): string | undefined {
  const trimmed = input.trim().toLowerCase();
  const hex = trimmed.replace(/^(u\+|emoji_u)/u, '');
  if (/^[0-9a-f]{4,6}(_[0-9a-f]{4,6})*$/u.test(hex))
    return hex
      .split('_')
      .filter((cp) => cp !== 'fe0f')
      .join('_');
  const points = Array.from(input.trim(), (ch) => ch.codePointAt(0) ?? 0);
  if (points.length === 0 || points.some((cp) => cp < 0x2000)) return undefined;
  return points
    .filter((cp) => cp !== 0xfe0f)
    .map((cp) => cp.toString(16))
    .join('_');
}

interface Candidate {
  readonly pop: EmojiPop;
  readonly score: number;
}

function candidates(words: readonly EmojiWord[], skipped: ReadonlySet<number>): Candidate[] {
  return words.flatMap((word) => {
    const row = skipped.has(word.i) ? undefined : emojiRowFor(word.text);
    if (row === undefined) return [];
    const score = (row.strong ? 2 : 0) + (word.emphasis === true ? 1 : 0);
    return [{ pop: { word: word.i, atMs: word.output.startMs, emoji: row.emoji }, score }];
  });
}

function forced(words: readonly EmojiWord[], overrides: readonly EmojiOverride[]): EmojiPop[] {
  const byIndex = new Map(words.map((word) => [word.i, word]));
  return overrides.flatMap((override) => {
    const word = byIndex.get(override.word);
    const emoji = override.emoji === null ? undefined : emojiCode(override.emoji);
    return word === undefined || emoji === undefined
      ? []
      : [{ word: word.i, atMs: word.output.startMs, emoji }];
  });
}

/**
 * Emoji pops for the kept words: table words on emotional and key words, strongest first
 * (emotional peaks, then emphasised words, then earlier), at most one per `minGapMs`.
 * Overrides always win: a word with an emoji gets it, a word with null never gets one.
 * Deterministic: the same words and options give the same pops, in time order.
 */
export function pickEmojiPops(
  words: readonly EmojiWord[],
  options: EmojiPickOptions = {},
): EmojiPop[] {
  const gap = options.minGapMs ?? EMOJI_MIN_GAP_MS;
  const overrides = options.overrides ?? [];
  const chosen = forced(words, overrides);
  const skipped = new Set(overrides.map((override) => override.word));
  const ranked = candidates(words, skipped).sort(
    (a, b) => b.score - a.score || a.pop.atMs - b.pop.atMs,
  );
  for (const { pop } of ranked) {
    if (chosen.every((other) => Math.abs(other.atMs - pop.atMs) >= gap)) chosen.push(pop);
  }
  return chosen.sort((a, b) => a.atMs - b.atMs);
}
