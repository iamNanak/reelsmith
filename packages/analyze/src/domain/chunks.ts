import type { TimeRange } from '@reelsmith/schema';

/** Ten minutes of audio per whisper run: about 40 MB of samples, whatever the source length. */
export const CHUNK_MS = 600_000;
/**
 * Each chunk hears this much of its neighbour. Whisper and VAD lose up to about 5 s at a chunk's
 * end (measured on a 30 min source), and the seam sits mid-overlap, so each side keeps only words
 * at least 5 s from its own edge.
 */
export const CHUNK_OVERLAP_MS = 10_000;

export interface ChunkWindow {
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
}

export interface ChunkOptions {
  readonly chunkMs?: number;
  readonly overlapMs?: number;
}

/**
 * Overlapping windows over [0, durationMs]: each starts `overlapMs` before the previous one
 * ends. A last window shorter than a quarter chunk is folded into the one before it.
 */
export function planChunks(durationMs: number, options: ChunkOptions = {}): ChunkWindow[] {
  const chunkMs = options.chunkMs ?? CHUNK_MS;
  const overlapMs = options.overlapMs ?? CHUNK_OVERLAP_MS;
  const step = chunkMs - overlapMs;
  const starts: number[] = [0];
  while ((starts.at(-1) ?? 0) + chunkMs < durationMs) {
    starts.push((starts.at(-1) ?? 0) + step);
  }
  const lastStart = starts.at(-1) ?? 0;
  if (starts.length > 1 && durationMs - lastStart < chunkMs / 4) starts.pop();
  return starts.map((startMs, index) => ({
    index,
    startMs,
    endMs: index === starts.length - 1 ? durationMs : startMs + chunkMs,
  }));
}

/** The middle of the overlap between a window and the next one. */
export function seamBetween(before: ChunkWindow, after: ChunkWindow): number {
  return Math.round((after.startMs + before.endMs) / 2);
}

/** The part of the source a window speaks for: seam to seam, so the parts tile the source. */
export function ownedRange(windows: readonly ChunkWindow[], index: number): TimeRange {
  const window = windows[index];
  if (window === undefined) return { startMs: 0, endMs: 0 };
  const before = windows[index - 1];
  const after = windows[index + 1];
  return {
    startMs: before === undefined ? window.startMs : seamBetween(before, window),
    endMs: after === undefined ? window.endMs : seamBetween(window, after),
  };
}

/** Ranges cut to the window's owned part (ranges are in source time). */
export function clipToOwned(ranges: readonly TimeRange[], owned: TimeRange): TimeRange[] {
  return ranges
    .map((r) => ({
      startMs: Math.max(r.startMs, owned.startMs),
      endMs: Math.min(r.endMs, owned.endMs),
    }))
    .filter((r) => r.endMs > r.startMs);
}
