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
