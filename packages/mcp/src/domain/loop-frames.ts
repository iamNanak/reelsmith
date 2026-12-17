import type { PlanIssue } from '@reelsmith/schema';
import { lumaOf, meanDiff, type PixelFrame, type Plane } from './broll-qc-pixels.js';
import { warn } from './limit-kit.js';

/**
 * Mean absolute luma change (0–255, as `meanDiff`) between a short reel's first and last frame
 * above which the replay reads as a jump. Matches broll-qc's CUT_DIFF (a change it calls a hard
 * cut) and sits well above its MOVING (6): a speaker who shifts a little still passes.
 * Provisional, calibrated in Task 8 on the Jupitrr render.
 */
export const LOOP_DIFF_MAX = 30;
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
