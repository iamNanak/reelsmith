import { resolveAnchor } from './build-timeline.js';
import { GRADE_FADE_MS, type Grade, type GradeRange } from './grade.js';
import type { Timeline } from './timeline.js';

/** Where one grade range sits in the finished reel, in output ms. */
export interface GradeRangeTime {
  /** Index in `grade.ranges`. */
  readonly index: number;
  readonly range: GradeRange;
  /** The look is full from the first kept word's start… */
  readonly startMs: number;
  /** …until the last kept word's end. */
  readonly endMs: number;
  /** Fade before startMs: GRADE_FADE_MS, less at the reel start or near another range. */
  readonly fadeInMs: number;
  /** Fade after endMs: GRADE_FADE_MS, less at the reel end or near another range. */
  readonly fadeOutMs: number;
}

type Placed = Omit<GradeRangeTime, 'fadeInMs' | 'fadeOutMs'>;

function placed(grade: Grade, timeline: Timeline): Placed[] {
  return (grade.ranges ?? []).flatMap((range, index): Placed[] => {
    const span = resolveAnchor(timeline, range.anchor);
    if (span === undefined) return [];
    return [{ index, range, startMs: span.startMs, endMs: span.endMs }];
  });
}

/**
 * The output times of every grade range whose words are not all cut, in plan order. Two
 * ranges closer than two fades share the gap: each fade gets half of it.
 */
export function gradeRangeTimes(grade: Grade | undefined, timeline: Timeline): GradeRangeTime[] {
  if (grade === undefined) return [];
  const ranges = placed(grade, timeline);
  return ranges.map((range, k) => {
    const before = ranges[k - 1];
    const after = ranges[k + 1];
    const roomBefore = before === undefined ? range.startMs : (range.startMs - before.endMs) / 2;
    const roomAfter =
      after === undefined ? timeline.durationMs - range.endMs : (after.startMs - range.endMs) / 2;
    return {
      ...range,
      fadeInMs: Math.max(0, Math.min(GRADE_FADE_MS, roomBefore)),
      fadeOutMs: Math.max(0, Math.min(GRADE_FADE_MS, roomAfter)),
    };
  });
}
