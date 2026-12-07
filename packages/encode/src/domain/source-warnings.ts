import type { FrameRate } from '@reelsmith/schema';
import type { ColourWarning } from './colour-steps.js';
import type { FrameSpanPlan } from './frame-spans.js';

/**
 * Things `openSourceFrames` worked around. The frames still come out; the caller (mcp)
 * copies these into the RenderReport's `issues` as warnings.
 */
export type SourceWarningCode = ColourWarning | 'MASK_SHORT' | 'MASK_NOT_FOUND' | 'MASK_UNREADABLE';

export interface SourceWarning {
  readonly code: SourceWarningCode;
  readonly message: string;
}

export const SOURCE_WARNING_TEXT: Readonly<Record<ColourWarning, string>> = {
  HDR_APPROXIMATE:
    'The clip is HDR; colours were converted to SDR without tone mapping and may look flat.',
};

/** A mask this many frames short just repeats its last frame (rounding at the clip's end). */
export const MASK_REPEAT_LIMIT = 2;

/** Frames in a file on the shared grid: ffprobe's count when known, else from its duration. */
export function framesInFile(
  facts: { readonly frameCount?: number; readonly durationMs: number },
  rate: FrameRate,
): number {
  if (facts.frameCount !== undefined) return facts.frameCount;
  return Math.round((facts.durationMs * rate.num) / (rate.den * 1000));
}

export interface MaskFit {
  /** Opaque (255) frames to append to the mask so it covers every kept frame. */
  readonly padFrames: number;
  readonly warning?: SourceWarning;
}

/**
 * How a mask of `maskFrames` frames covers the kept source frames. Up to MASK_REPEAT_LIMIT
 * short: alphamerge repeats the last mask frame. More: the missing frames get alpha 255
 * (as with no mask) plus a MASK_SHORT warning; the frames the mask has still use it.
 */
export function maskFit(input: {
  readonly maskFrames: number;
  readonly plan: FrameSpanPlan;
}): MaskFit {
  const needed = Math.max(0, ...input.plan.spans.map((span) => span.endFrame));
  const short = needed - input.maskFrames;
  if (short <= MASK_REPEAT_LIMIT) return { padFrames: 0 };
  const warning: SourceWarning = {
    code: 'MASK_SHORT',
    message:
      `The person mask ends ${String(short)} frames before the last kept frame; ` +
      'those frames have no person cut-out (alpha 255).',
  };
  // A little extra so a frame-count estimate that is one or two off never leaves a gap.
  return { padFrames: short + MASK_REPEAT_LIMIT, warning };
}
