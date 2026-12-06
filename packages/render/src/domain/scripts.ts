/**
 * Text facts the caption and slot code needs: visible characters (graphemes) and which writing
 * systems a string uses, so we pick bundled fallback fonts and warn about right-to-left text.
 */

export type ScriptName = 'latin' | 'devanagari' | 'emoji' | 'arabic' | 'hebrew' | 'other-letters';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Splits text into what a reader sees as single characters. "क्ष" (3 code points) and "👋🏽"
 * (2 code points) are one grapheme each; breaking inside one would render broken glyphs.
 */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

export function graphemeCount(text: string): number {
  return graphemes(text).length;
}

const SCRIPT_TESTS: readonly (readonly [ScriptName, RegExp])[] = [
  ['latin', /\p{Script=Latin}/u],
  ['devanagari', /\p{Script=Devanagari}/u],
  ['emoji', /\p{Extended_Pictographic}/u],
  ['arabic', /\p{Script=Arabic}/u],
  ['hebrew', /\p{Script=Hebrew}/u],
];

const KNOWN_LETTER = /[\p{Script=Latin}\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Hebrew}]/u;
const ANY_LETTER = /\p{L}/gu;

function hasOtherLetters(text: string): boolean {
  return Array.from(text.matchAll(ANY_LETTER)).some((match) => !KNOWN_LETTER.test(match[0]));
}

/** The writing systems used in `text`. Digits, spaces and punctuation belong to none. */
export function scriptsIn(text: string): Set<ScriptName> {
  const found = new Set<ScriptName>();
  for (const [name, test] of SCRIPT_TESTS) {
    if (test.test(text)) found.add(name);
  }
  if (hasOtherLetters(text)) found.add('other-letters');
  return found;
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** Phase 1 shapes right-to-left text left-to-right and warns (CAPTION_RTL_UNSUPPORTED). */
export function hasRtl(text: string): boolean {
  return RTL.test(text);
}
