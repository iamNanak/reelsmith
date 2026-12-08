import type { CanvasSize } from './canvas.js';
import type { TimeRange } from './time.js';

/**
 * The split-screen rules shared by render (the footage half) and viz (the visual half), so
 * both always cut at the same frame and meet at the same row.
 */

/** Height of the seam line drawn where the two halves meet, centred on the split row. */
export const SPLIT_SEAM_PX = 4;

const SPLIT_ASPECTS = [9 / 16, 1];

/**
 * The row where the visual half ends and the speaker half starts, or undefined when the frame
 * does not split and a split visual shows full-screen instead: on 16:9, 4:5 and 4:3, and when
 * the captions (`captionTop`, the caption box's top row) would sit in the top half.
 */
export function splitRow(size: CanvasSize, captionTop?: number): number | undefined {
  const aspect = size.width / size.height;
  if (!SPLIT_ASPECTS.some((target) => Math.abs(aspect - target) < 0.01)) return undefined;
  const row = Math.round(size.height / 2);
  return captionTop !== undefined && captionTop < row ? undefined : row;
}

/**
 * When a split visual is on screen, in output ms: exactly its words (hard cut in and out),
 * ended early by the next visual's start.
 */
export function splitActiveRange(window: TimeRange, exitByMs?: number): TimeRange {
  const endMs = Math.min(window.endMs, exitByMs ?? window.endMs);
  return { startMs: window.startMs, endMs: Math.max(window.startMs, endMs) };
}
