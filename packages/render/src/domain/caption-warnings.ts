import type { PlanIssue } from '@reelsmith/schema';
import type { CaptionUnit } from './caption-units.js';
import { hasRtl } from './scripts.js';

/** Phase 1 does not lay out right-to-left text; it is shaped left-to-right with a warning. */
export function captionScriptIssues(units: readonly CaptionUnit[]): PlanIssue[] {
  const words = units.filter((unit) => hasRtl(unit.text)).flatMap((unit) => unit.words);
  if (words.length === 0) return [];
  return [
    {
      severity: 'warning',
      code: 'CAPTION_RTL_UNSUPPORTED',
      path: 'captions',
      message: `Words ${words.join(', ')} are right-to-left text, which Phase 1 draws left-to-right.`,
      hint: 'Turn captions off for this clip, or give those words a transliteration with a caption override or a `captions.replace` entry.',
    },
  ];
}

/**
 * Characters no bundled font can draw would show as empty boxes. The render still goes ahead;
 * `missingGlyphs` comes from the painter, which knows the fonts.
 */
export function captionGlyphIssues(
  units: readonly CaptionUnit[],
  missingGlyphs: (text: string) => readonly string[],
): PlanIssue[] {
  const missing = new Set<string>();
  const words = units.flatMap((unit) => {
    const chars = missingGlyphs(unit.text);
    chars.forEach((char) => missing.add(char));
    return chars.length === 0 ? [] : unit.words;
  });
  if (words.length === 0) return [];
  return [
    {
      severity: 'warning',
      code: 'CAPTION_GLYPH_MISSING',
      path: 'captions',
      message: `No bundled font can draw ${[...missing].join(' ')} (words ${words.join(', ')}); they show as empty boxes.`,
      hint: 'Add a caption override (or a `captions.replace` entry) for those words using characters the fonts cover.',
    },
  ];
}

/** The words a translation segment translates, inclusive. */
interface SegmentText {
  readonly startWord: number;
  readonly endWord: number;
  /** As drawn (already upper-cased when the translation look says so). */
  readonly text: string;
}

/** Translation text no font in the translation chain can draw (CJK, Thai, … are not bundled). */
export function translationGlyphIssues(
  segments: readonly SegmentText[],
  missingGlyphs: (text: string) => readonly string[],
): PlanIssue[] {
  const missing = new Set<string>();
  const ranges = segments.flatMap((segment) => {
    const chars = missingGlyphs(segment.text);
    chars.forEach((char) => missing.add(char));
    return chars.length === 0 ? [] : [`${String(segment.startWord)}–${String(segment.endWord)}`];
  });
  if (ranges.length === 0) return [];
  return [
    {
      severity: 'warning',
      code: 'CAPTION_GLYPH_MISSING',
      path: 'captions.translation',
      message: `No font in the translation's font chain can draw ${[...missing].join(' ')} in the translation (segments ${ranges.join(', ')}); they show as empty boxes.`,
      hint: 'Write those segments in a script the fonts cover (Latin or Devanagari), or give the translation a style font that has them.',
    },
  ];
}
