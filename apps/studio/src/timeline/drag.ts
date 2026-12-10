// Range drags on the timeline: move an edge (or the whole range) by the pointer's delta, snap to
// word edges, stay inside the clip and never shorter than the minimum.
import type { TimeRange } from '@reelsmith/schema';

export type DragHandle = 'start' | 'end' | 'move';

interface WordLike {
  readonly range: TimeRange;
}

/** Every word start and end, sorted, each once. */
export function wordEdges(words: readonly WordLike[]): number[] {
  const edges = new Set<number>();
  for (const word of words) {
    edges.add(word.range.startMs);
    edges.add(word.range.endMs);
  }
  return [...edges].sort((a, b) => a - b);
}

/** The nearest edge within `thresholdMs`, else `ms` unchanged. Binary search: edges are sorted. */
export function snapMs(ms: number, edges: readonly number[], thresholdMs: number): number {
  let lo = 0;
  let hi = edges.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((edges[mid] ?? 0) < ms) lo = mid + 1;
    else hi = mid;
  }
  const near = [edges[lo - 1], edges[lo]].filter((e): e is number => e !== undefined);
  let best = ms;
  let bestGap = thresholdMs;
  for (const edge of near) {
    const gap = Math.abs(edge - ms);
    if (gap <= bestGap) {
      best = edge;
      bestGap = gap;
    }
  }
  return best;
}

export interface RangeDrag {
  readonly range: TimeRange;
  readonly handle: DragHandle;
  /** Pointer movement since pointer-down, in ms (so the grab offset is kept). */
  readonly deltaMs: number;
  readonly durationMs: number;
  readonly edges: readonly number[];
  readonly snapThresholdMs: number;
  readonly minLengthMs?: number;
}

export function dragRange(drag: RangeDrag): TimeRange {
  const minLength = drag.minLengthMs ?? 40;
  const snap = (ms: number) => snapMs(ms, drag.edges, drag.snapThresholdMs);
  const { startMs, endMs } = drag.range;
  if (drag.handle === 'start') {
    const start = clamp(snap(startMs + drag.deltaMs), 0, endMs - minLength);
    return { startMs: Math.round(start), endMs };
  }
  if (drag.handle === 'end') {
    const end = clamp(snap(endMs + drag.deltaMs), startMs + minLength, drag.durationMs);
    return { startMs, endMs: Math.round(end) };
  }
  return moveRange(drag, snap);
}

function moveRange(drag: RangeDrag, snap: (ms: number) => number): TimeRange {
  const length = drag.range.endMs - drag.range.startMs;
  const raw = drag.range.startMs + drag.deltaMs;
  const byStart = snap(raw);
  const byEnd = snap(raw + length) - length;
  // Only an end that actually snapped competes; the closer snap wins.
  const gapStart = byStart === raw ? Infinity : Math.abs(byStart - raw);
  const gapEnd = byEnd === raw ? Infinity : Math.abs(byEnd - raw);
  let start = raw;
  if (gapStart !== Infinity || gapEnd !== Infinity) start = gapStart <= gapEnd ? byStart : byEnd;
  const clamped = clamp(start, 0, drag.durationMs - length);
  return { startMs: Math.round(clamped), endMs: Math.round(clamped + length) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The words a source range covers (by midpoint), as an anchor; undefined if none. */
export function rangeToAnchor(
  range: TimeRange,
  words: readonly WordLike[],
): { startWord: number; endWord: number } | undefined {
  let startWord = -1;
  let endWord = -1;
  words.forEach((word, i) => {
    const mid = (word.range.startMs + word.range.endMs) / 2;
    if (mid < range.startMs || mid > range.endMs) return;
    if (startWord < 0) startWord = i;
    endWord = i;
  });
  return startWord < 0 ? undefined : { startWord, endWord };
}

/** The word under a source time, or the nearest one. */
export function wordAt(ms: number, words: readonly WordLike[]): number | undefined {
  let best: number | undefined;
  let bestGap = Infinity;
  words.forEach((word, i) => {
    const gap =
      ms < word.range.startMs ? word.range.startMs - ms : Math.max(0, ms - word.range.endMs);
    if (gap < bestGap) {
      best = i;
      bestGap = gap;
    }
  });
  return best;
}
