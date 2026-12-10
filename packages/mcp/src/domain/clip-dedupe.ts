import { bareWord } from './word-kinds.js';

/**
 * Word pairs: whisper hears the same speech a little differently each time (measured on a
 * talk heard three times: 50-68 % of pairs shared, under 50 % of three-word runs; unrelated
 * spans of the same source: at most 6 % of pairs).
 */
const SHINGLE = 2;
/** Share of the shorter text's pairs found in the other above which it is a repeat. */
const SAME_SHARE = 0.4;

/** The text's two-word runs, case and punctuation ignored. */
export function shinglesOf(text: string): ReadonlySet<string> {
  const words = text
    .split(/\s+/u)
    .map(bareWord)
    .filter((word) => word !== '');
  if (words.length < SHINGLE) return new Set([words.join(' ')]);
  const runs = new Set<string>();
  for (let i = 0; i + SHINGLE <= words.length; i++) {
    runs.add(words.slice(i, i + SHINGLE).join(' '));
  }
  return runs;
}

/**
 * True when two spans say nearly the same words: a talk given twice, a re-uploaded segment or
 * a retake. Containment, not overlap, so a span inside a longer repeat also counts.
 */
export function nearlySame(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size === 0) return false;
  let shared = 0;
  for (const run of small) if (large.has(run)) shared += 1;
  return shared / small.size > SAME_SHARE;
}
