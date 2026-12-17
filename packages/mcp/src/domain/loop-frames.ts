import type { PlanIssue } from '@reelsmith/schema';
import { lumaOf, meanDiff, type PixelFrame, type Plane } from './broll-qc-pixels.js';
import { warn } from './limit-kit.js';

/**
 * Mean absolute luma change (0–255, as `meanDiff`, at 64 px wide) between a short reel's first and
 * last frame above which the replay reads as a jump. Measured on the Jupitrr talking head (one
 * shot, 9:16): first frame against later frames of the same shot gave 14–44 (head and hand moves,
 * captions); against a full-screen board ending, 63; against a white card, 176. 55 lets a single
 * shot loop pass and still catches an ending on a full-screen visual or a different scene.
 */
export const LOOP_DIFF_MAX = 55;
/** Mean luma (0–1) under which a frame counts as black: a fade, where any loop is fine. */
const NEAR_BLACK = 0.05;

/** LOOP_MISMATCH when the last frame does not lead back into the first one. */
export function loopMismatch(first: PixelFrame, last: PixelFrame): PlanIssue | undefined {
  if (first.width !== last.width || first.height !== last.height) return undefined;
  const a = planeOf(first);
  const b = planeOf(last);
  if (nearBlack(a) || nearBlack(b)) return undefined;
  const full = { x0: 0, x1: a.width, y0: 0, y1: a.height };
  const diff = meanDiff(a, b, full);
  if (diff <= LOOP_DIFF_MAX) return undefined;
  return warn(
    { code: 'LOOP_MISMATCH', path: 'cuts' },
    `The last frame looks nothing like the first (difference ${diff.toFixed(0)} of 255, over ${String(LOOP_DIFF_MAX)}); the reel jumps when it replays instead of looping.`,
    'End on the speaker in the same framing as the opening: cut or shorten a visual that covers the last second.',
  );
}

function planeOf(frame: PixelFrame): Plane {
  return { width: frame.width, height: frame.height, luma: lumaOf(frame) };
}

function nearBlack(plane: Plane): boolean {
  let sum = 0;
  for (const v of plane.luma) sum += v;
  return sum / Math.max(1, plane.luma.length) / 255 < NEAR_BLACK;
}
