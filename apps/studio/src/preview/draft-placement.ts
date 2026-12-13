// Where a drafted window goes on the reel's clock, checked before it reaches the player. The
// reply's meanings (tests/contracts/render-draft-replies.json): `startMs` is the exact time of
// the window's first frame, which is where its timestamp 0 goes; `firstFrame` counts FULL-RATE
// output frames; `fps` is the window file's rate (the reel's rate over the stride). Dividing
// firstFrame by fps put every window at twice its time on a 30 fps reel (QA C1).
import type { DraftReply } from '../api.js';

/** Float noise in times worked out from fractions (seconds). */
const EPS_SEC = 0.002;

export const MISPLACED =
  'The draft did not line up with the reel. Retry, or switch to Raw; this is a bug.';

export interface Placement {
  /** Where the window's timestamp 0 goes on the reel's (output) clock. */
  readonly startSec: number;
  /** The window file's frame rate: one of its frames lasts 1 / fps. */
  readonly fps: number;
}

const positive = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value > 0;

/**
 * The placement of a reply for the grid window `range`, or undefined when the reply does not
 * fit it: it must start at the grid start or up to one draft frame later (the engine starts on
 * a stride-aligned frame), and its frames must reach the window's end within one draft frame
 * (the window before the next one covers the rest).
 */
export function placementOf(
  reply: Pick<DraftReply, 'startMs' | 'fps' | 'frameCount'>,
  range: { readonly startMs: number; readonly endMs: number },
): Placement | undefined {
  const { startMs, fps, frameCount } = reply;
  if (startMs === undefined || !Number.isFinite(startMs) || !positive(fps)) return undefined;
  if (!positive(frameCount)) return undefined;
  const startSec = startMs / 1000;
  const frameSec = 1 / fps;
  const gridStart = range.startMs / 1000;
  const early = startSec < gridStart - EPS_SEC;
  const late = startSec > gridStart + frameSec + EPS_SEC;
  const short = startSec + frameCount * frameSec < range.endMs / 1000 - frameSec - EPS_SEC;
  return early || late || short ? undefined : { startSec, fps };
}

/** How far inside a window its buffered video is checked: a frame late start, float noise. */
export function windowSlackSec(fps: number): number {
  return Math.max(0.1, (positive(fps) ? 1 / fps : 0) + 0.01);
}
