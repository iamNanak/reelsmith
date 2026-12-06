import type { TimeRange } from './time.js';

/**
 * The source footage actually removed: ranges clamped to [0, durationMs], empty ones dropped,
 * sorted, and overlapping or touching ones joined. Touching cuts are valid in a plan, so every
 * check and the timeline must look at these spans, not at single cuts.
 */
export function mergeCutRanges(ranges: readonly TimeRange[], durationMs: number): TimeRange[] {
  const clamped = ranges
    .map((range) => ({
      startMs: Math.max(0, range.startMs),
      endMs: Math.min(durationMs, range.endMs),
    }))
    .filter((range) => range.endMs > range.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const merged: TimeRange[] = [];
  for (const range of clamped) {
    const last = merged.at(-1);
    if (last !== undefined && range.startMs <= last.endMs) {
      merged[merged.length - 1] = {
        startMs: last.startMs,
        endMs: Math.max(last.endMs, range.endMs),
      };
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/** True when the inner range lies entirely inside one of the spans. */
export function isInsideSpans(inner: TimeRange, spans: readonly TimeRange[]): boolean {
  return spans.some((span) => span.startMs <= inner.startMs && span.endMs >= inner.endMs);
}
