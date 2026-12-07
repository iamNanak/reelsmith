/** Caption letter case and words per line from caption text (when an OCR reader gives it). Pure. */
import { clamp, median } from './stats.js';

export type CaptionCase = 'upper' | 'lower' | 'sentence' | 'mixed';

/** Share of lines that must agree before a case other than 'mixed' is reported. */
const MAJORITY = 0.6;

/** Letters that have a case (Latin, Greek, Cyrillic…); digits, emoji and CJK are skipped. */
function letters(line: string): string[] {
  return line.match(/[\p{Lu}\p{Ll}]/gu) ?? [];
}

const isUpper = (char: string): boolean => /\p{Lu}/u.test(char);

function lineCase(line: string): CaptionCase | undefined {
  const chars = letters(line);
  const first = chars[0];
  if (first === undefined) return undefined;
  if (chars.length > 1 && chars.every(isUpper)) return 'upper';
  if (chars.every((char) => !isUpper(char))) return 'lower';
  const restUpper = chars.slice(1).filter(isUpper).length;
  const words = line.split(/\s+/).filter((word) => word !== '').length;
  // A capital first letter, plus at most one more capital per four words (names, "I").
  if (isUpper(first) && restUpper <= Math.ceil(words / 4)) return 'sentence';
  return 'mixed';
}

/** The case most caption lines share, 'mixed' when they disagree, undefined with no letters. */
export function classifyCase(lines: readonly string[]): CaptionCase | undefined {
  const cases = lines.map(lineCase).filter((value): value is CaptionCase => value !== undefined);
  if (cases.length === 0) return undefined;
  const counts = new Map<CaptionCase, number>();
  for (const value of cases) counts.set(value, (counts.get(value) ?? 0) + 1);
  for (const [value, count] of counts) {
    if (count / cases.length >= MAJORITY) return value;
  }
  return 'mixed';
}

/** Median words per caption line, 1–12, or undefined with no words. */
export function wordsPerLine(lines: readonly string[]): number | undefined {
  const counts = lines
    .map((line) => line.split(/\s+/).filter((word) => letters(word).length > 0).length)
    .filter((count) => count > 0);
  const middle = median(counts);
  return middle === undefined ? undefined : clamp(Math.round(middle), 1, 12);
}
