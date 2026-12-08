import type { Grade } from './grade.js';
import { formatPath, type PlanIssue } from './issues.js';

/** GRADE_RANGE_OVERLAP: ranges must be listed in word order and must not share a word. */
export function checkGradeRanges(grade: Grade | undefined): PlanIssue[] {
  const ranges = grade?.ranges ?? [];
  return ranges.flatMap((range, i): PlanIssue[] => {
    const previous = ranges[i - 1];
    if (previous === undefined || range.anchor.startWord > previous.anchor.endWord) return [];
    return [
      {
        severity: 'error',
        code: 'GRADE_RANGE_OVERLAP',
        path: formatPath(['grade', 'ranges', i, 'anchor', 'startWord']),
        message: `Grade range ${String(i)} starts at word ${String(range.anchor.startWord)}, inside or before range ${String(i - 1)} (words ${String(previous.anchor.startWord)}–${String(previous.anchor.endWord)}).`,
        hint: `List ranges in word order and start this one after word ${String(previous.anchor.endWord)}.`,
      },
    ];
  });
}
