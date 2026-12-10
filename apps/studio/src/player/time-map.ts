// Maps between the rendered video's time (OUTPUT) and the clip's time (SOURCE) via the
// timeline segments buildTimeline derives from the plan's cuts.
import type { TimelineSegment } from '@reelsmith/schema';

export function outputToSource(segments: readonly TimelineSegment[], outputMs: number): number {
  let previous: TimelineSegment | undefined;
  for (const segment of segments) {
    if (outputMs < segment.outputStartMs) break;
    previous = segment;
  }
  if (previous === undefined) return segments[0]?.sourceStartMs ?? outputMs;
  const length = previous.sourceEndMs - previous.sourceStartMs;
  return previous.sourceStartMs + Math.min(outputMs - previous.outputStartMs, length);
}

/** A source time inside a cut maps to where the output resumes after it. */
export function sourceToOutput(segments: readonly TimelineSegment[], sourceMs: number): number {
  let out = 0;
  for (const segment of segments) {
    if (sourceMs < segment.sourceStartMs) return segment.outputStartMs;
    if (sourceMs <= segment.sourceEndMs) {
      return segment.outputStartMs + (sourceMs - segment.sourceStartMs);
    }
    out = segment.outputStartMs + (segment.sourceEndMs - segment.sourceStartMs);
  }
  return out;
}
