/**
 * Where a creator puts captions: the median centre of the strongest text band over every sampled
 * frame of every reel. Captions stay put while the footage changes, so the median ignores the
 * odd sign or title that shows up in a few frames. Pure.
 */
import { median, roundTo } from './stats.js';
import { strongestBand, type GrayFrame, type TextBand } from './text-bands.js';

/** Text found in one reel's sampled frames. */
export interface ReelCaptions {
  readonly framesSampled: number;
  /** The strongest band of each frame that had one. */
  readonly bands: readonly TextBand[];
}

export interface CaptionPlacement {
  readonly yFraction: number;
  /** Share of sampled frames with a text band. */
  readonly hitRatio: number;
}

/** Below this share of frames with text, the reels are treated as having no burned-in captions. */
const MIN_CAPTION_HIT_RATIO = 0.25;

export function readCaptionBands(frames: readonly GrayFrame[]): ReelCaptions {
  const bands = frames
    .map((frame) => strongestBand(frame))
    .filter((band): band is TextBand => band !== undefined);
  return { framesSampled: frames.length, bands };
}

/** The caption placement over all reels, or undefined when too few frames show text. */
export function placeCaptions(reels: readonly ReelCaptions[]): CaptionPlacement | undefined {
  const sampled = reels.reduce((sum, reel) => sum + reel.framesSampled, 0);
  const centres = reels.flatMap((reel) => reel.bands.map((band) => band.centerFraction));
  const hitRatio = sampled > 0 ? centres.length / sampled : 0;
  const centre = median(centres);
  if (centre === undefined || hitRatio < MIN_CAPTION_HIT_RATIO) return undefined;
  return { yFraction: roundTo(centre, 3), hitRatio: roundTo(hitRatio, 2) };
}
