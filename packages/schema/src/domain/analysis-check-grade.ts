import type { Grade } from './grade.js';
import { GRADE_FADE_MS } from './grade.js';
import { gradeRangeTimes } from './grade-range-times.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { Timeline } from './timeline.js';

/** Each range is one more full-frame pass; more than this costs render time for little gain. */
const MAX_RANGES = 3;

export interface GradeCheckInput {
  readonly grade: Grade | undefined;
  readonly timeline: Timeline;
  readonly wordCount: number;
}

function rangePath(i: number, ...rest: string[]): string {
  return formatPath(['grade', 'ranges', i, ...rest]);
}

function wordIssues(grade: Grade, wordCount: number): PlanIssue[] {
  return (grade.ranges ?? []).flatMap((range, i): PlanIssue[] => {
    if (range.anchor.endWord < wordCount) return [];
    return [
      {
        severity: 'error',
        code: 'WORD_OUT_OF_RANGE',
        path: rangePath(i, 'anchor', 'endWord'),
        message: `Grade range ${String(i)} ends at word ${String(range.anchor.endWord)}, but the transcript has ${String(wordCount)} words.`,
        hint: `Anchor it to words 0 to ${String(Math.max(wordCount - 1, 0))}.`,
      },
    ];
  });
}

function cutIssues(grade: Grade, timeline: Timeline, wordCount: number): PlanIssue[] {
  const placed = new Set(gradeRangeTimes(grade, timeline).map((time) => time.index));
  return (grade.ranges ?? []).flatMap((range, i): PlanIssue[] => {
    if (placed.has(i) || range.anchor.endWord >= wordCount) return [];
    return [
      {
        severity: 'warning',
        code: 'GRADE_RANGE_CUT',
        path: rangePath(i, 'anchor'),
        message: `Every word of grade range ${String(i)} is cut, so its look never shows.`,
        hint: 'Anchor it to kept words, or remove the range.',
      },
    ];
  });
}

function closeIssues(grade: Grade, timeline: Timeline): PlanIssue[] {
  const times = gradeRangeTimes(grade, timeline);
  return times.flatMap((time, k): PlanIssue[] => {
    const before = times[k - 1];
    if (before === undefined) return [];
    const gap = time.startMs - before.endMs;
    if (gap >= 2 * GRADE_FADE_MS) return [];
    return [
      {
        severity: 'warning',
        code: 'GRADE_RANGES_CLOSE',
        path: rangePath(time.index, 'anchor'),
        message: `Grade range ${String(time.index)} starts ${String(Math.round(gap))} ms after range ${String(before.index)} ends, so both fades are shortened.`,
        hint: `Leave at least ${String(2 * GRADE_FADE_MS)} ms between ranges, or join them into one.`,
      },
    ];
  });
}

function manyIssue(grade: Grade): PlanIssue[] {
  const count = grade.ranges?.length ?? 0;
  if (count <= MAX_RANGES) return [];
  return [
    {
      severity: 'warning',
      code: 'GRADE_RANGES_MANY',
      path: 'grade.ranges',
      message: `The plan has ${String(count)} grade ranges; each one adds a full-frame pass and the look stops reading as a change.`,
      hint: 'Keep ranges for one or two beats, such as the twist or the key number.',
    },
  ];
}

/** WORD_OUT_OF_RANGE (error), GRADE_RANGE_CUT, GRADE_RANGES_CLOSE and GRADE_RANGES_MANY. */
export function gradeRangeIssues({ grade, timeline, wordCount }: GradeCheckInput): PlanIssue[] {
  if (grade?.ranges === undefined) return [];
  return [
    ...wordIssues(grade, wordCount),
    ...cutIssues(grade, timeline, wordCount),
    ...closeIssues(grade, timeline),
    ...manyIssue(grade),
  ];
}
