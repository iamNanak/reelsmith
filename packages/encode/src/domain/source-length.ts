import type { FrameRate } from '@reelsmith/schema';
import type { FrameSpanPlan } from './frame-spans.js';
import type { VideoFacts } from './probe-facts.js';

/** Source frame just after the last kept one (span ends are exclusive); 0 with no spans. */
export function lastKeptFrame(plan: FrameSpanPlan): number {
  return Math.max(0, ...plan.spans.map((span) => span.endFrame));
}

type LengthFacts = Pick<
  VideoFacts,
  'durationMs' | 'frameCount' | 'packetCount' | 'avgFrameRate' | 'rFrameRate'
>;

/**
 * Frames the video stream itself fills on the shared grid. This can be fewer than the
 * analysis duration suggests when the audio runs past the last video frame.
 * From the stream's own duration when known (exact on the grid); otherwise a frame or packet
 * count converted from the stream's rate to the grid, which is an estimate (VFR clips can be
 * a frame or two off; MASK_REPEAT_LIMIT and HOLD_MARGIN absorb that). Unknown → undefined.
 */
export function videoFramesOnGrid(video: LengthFacts, rate: FrameRate): number | undefined {
  if (video.durationMs !== undefined) {
    return Math.round((video.durationMs * rate.num) / (rate.den * 1000));
  }
  const count = video.frameCount ?? video.packetCount;
  if (count === undefined) return undefined;
  const own = video.avgFrameRate ?? video.rFrameRate;
  if (own === undefined) return count;
  return Math.round((count * rate.num * own.den) / (rate.den * own.num));
}

/** Extra held frames beyond the estimate, so a count one or two off never leaves a gap. */
export const HOLD_MARGIN = 2;

/**
 * Frames to repeat at the end of the video (tpad clone) so a cut that keeps frames past the
 * last video frame (audio longer than video) still gets every kept frame: the last picture
 * is held. 0 when the video covers every kept frame or its length is unknown.
 */
export function holdFrames(plan: FrameSpanPlan, videoFrames: number | undefined): number {
  if (videoFrames === undefined) return 0;
  const past = lastKeptFrame(plan) - videoFrames;
  return past > 0 ? past + HOLD_MARGIN : 0;
}
