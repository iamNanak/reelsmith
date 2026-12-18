import {
  buildTimeline,
  resolveAnchor,
  type Analysis,
  type EditPlan,
  type FaceTrack,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';

/** A visual on the output timeline. */
export interface VisualWindow {
  readonly index: number;
  readonly id: string;
  readonly layout: string;
  readonly range: TimeRange;
}

/**
 * Layouts that hide (full-screen), halve (split) or shrink (face-circle) the speaker: cutaways.
 * A face-circle that falls back to full-screen stays a cutaway; visualWindows gives it the
 * 'full-screen' layout so the full-screen budget counts it too.
 */
export const CUTAWAY_LAYOUTS: ReadonlySet<string> = new Set([
  'full-screen',
  'split',
  'face-circle',
]);

/**
 * The plan's visuals on the output timeline, each with the layout that is drawn: one listed in
 * `fullScreen` (a face-circle that falls back on some canvas) is 'full-screen'.
 */
export function visualWindows(
  plan: EditPlan,
  timeline: Timeline,
  fullScreen: ReadonlySet<number> = new Set(),
): VisualWindow[] {
  return (plan.visuals ?? []).flatMap((visual, index) => {
    const range = resolveAnchor(timeline, visual.anchor);
    const layout = fullScreen.has(index) ? 'full-screen' : visual.layout;
    return range === undefined ? [] : [{ index, id: visual.id, layout, range }];
  });
}

export function reelTimeline(plan: EditPlan, analysis: Analysis): Timeline {
  return buildTimeline(plan, analysis);
}

/** Source ranges mapped onto the output, cut parts dropped. */
export function toOutputRanges(timeline: Timeline, source: TimeRange): TimeRange[] {
  return timeline.segments.flatMap((segment) => {
    const startMs = Math.max(source.startMs, segment.sourceStartMs);
    const endMs = Math.min(source.endMs, segment.sourceEndMs);
    if (endMs <= startMs) return [];
    const shift = segment.outputStartMs - segment.sourceStartMs;
    return [{ startMs: startMs + shift, endMs: endMs + shift }];
  });
}

/** The source time shown at an output time. */
export function toSourceMs(timeline: Timeline, outputMs: number): number | undefined {
  const segment = timeline.segments.findLast((s) => s.outputStartMs <= outputMs);
  if (segment === undefined) return undefined;
  const sourceMs = segment.sourceStartMs + outputMs - segment.outputStartMs;
  return sourceMs <= segment.sourceEndMs ? sourceMs : undefined;
}

/** Face seen per track sample; the nearest sample within 250 ms decides. */
export function faceSeenAt(track: FaceTrack | undefined, sourceMs: number): boolean {
  if (track === undefined || track.samples.length === 0) return true;
  let best: FaceTrack['samples'][number] | undefined;
  for (const sample of track.samples) {
    if (best === undefined || Math.abs(sample.atMs - sourceMs) < Math.abs(best.atMs - sourceMs)) {
      best = sample;
    }
  }
  return best === undefined || Math.abs(best.atMs - sourceMs) > 250 || best.box !== undefined;
}

export function overlapMs(a: TimeRange, b: TimeRange): number {
  return Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));
}
