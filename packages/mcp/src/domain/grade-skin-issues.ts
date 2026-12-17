import {
  resolveAnchor,
  type Analysis,
  type EditPlan,
  type FaceTrack,
  type PlanIssue,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import { SKIN_FACE_SHARE, STRONG_LUT } from './colour-limits.js';
import { warn } from './limit-kit.js';
import { reelTimeline } from './reel-windows.js';

export interface GradeSkinFacts {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly faceTrack: FaceTrack | undefined;
}

const NEUTRAL = 'neutral';
const HINT = 'Lower the strength to 0.6 or less, or use the LUT only on B-roll.';

/** Source-time spans of the kept footage that fall inside an output range. */
function sourceSpans(timeline: Timeline, output: TimeRange): TimeRange[] {
  return timeline.segments.flatMap((s) => {
    const startMs = Math.max(output.startMs, s.outputStartMs);
    const endMs = Math.min(output.endMs, s.outputStartMs + (s.sourceEndMs - s.sourceStartMs));
    if (endMs <= startMs) return [];
    const shift = s.sourceStartMs - s.outputStartMs;
    return [{ startMs: startMs + shift, endMs: endMs + shift }];
  });
}

function medianBoxArea(track: FaceTrack, spans: readonly TimeRange[]): number | undefined {
  const areas = track.samples
    .filter((s) => spans.some((r) => s.atMs >= r.startMs && s.atMs < r.endMs))
    .flatMap((s) => (s.box === undefined ? [] : [s.box.w * s.box.h]))
    .sort((a, b) => a - b);
  if (areas.length === 0) return undefined;
  const mid = Math.floor(areas.length / 2);
  return areas.length % 2 === 1 ? areas[mid] : ((areas[mid - 1] ?? 0) + (areas[mid] ?? 0)) / 2;
}

function bigFace(track: FaceTrack, timeline: Timeline, output: TimeRange): boolean {
  const area = medianBoxArea(track, sourceSpans(timeline, output));
  return area !== undefined && area > SKIN_FACE_SHARE;
}

function issue(path: string, lutId: string, strength: number): PlanIssue {
  return warn(
    { code: 'GRADE_STRONG_ON_SKIN', path },
    `The ${lutId} look at strength ${String(strength)} is strong while the speaker's face fills the frame; it can push skin tones orange or grey.`,
    HINT,
  );
}

/** A strong LUT over a big face (grade strength and grade ranges); warnings only. */
export function gradeSkinIssues({ plan, analysis, faceTrack }: GradeSkinFacts): PlanIssue[] {
  const grade = plan.grade;
  if (grade === undefined || faceTrack === undefined) return [];
  const timeline = reelTimeline(plan, analysis);
  // The base grade is measured over the whole reel, even where ranges override it.
  const whole = { startMs: 0, endMs: timeline.durationMs };
  const issues: PlanIssue[] = [];
  if (
    grade.lutId !== NEUTRAL &&
    grade.strength > STRONG_LUT &&
    bigFace(faceTrack, timeline, whole)
  ) {
    issues.push(issue('grade.strength', grade.lutId, grade.strength));
  }
  (grade.ranges ?? []).forEach((range, k) => {
    if (range.lutId === NEUTRAL || range.strength <= STRONG_LUT) return;
    const span = resolveAnchor(timeline, range.anchor);
    if (span !== undefined && bigFace(faceTrack, timeline, span)) {
      issues.push(issue(`grade.ranges.${String(k)}.strength`, range.lutId, range.strength));
    }
  });
  return issues;
}
