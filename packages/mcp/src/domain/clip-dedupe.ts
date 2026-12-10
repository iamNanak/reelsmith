import { bareWord } from './word-kinds.js';

/** Runs of this many words; two texts sharing most of them say the same thing. */
const SHINGLE = 3;
/** Share of the shorter text's runs also in the other: above this it is a repeat. */
const SAME_SHARE = 0.6;

/** The text's three-word runs, case and punctuation ignored. */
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
