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
      hint: 'Turn captions off for this clip, or override those words with a transliteration.',
    },
  ];
}
