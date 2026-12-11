import type { Analysis, EngineError, FrameRate } from '@reelsmith/schema';
import type { MaskInput } from '../domain/frame-mode.js';
import type { FrameSpanPlan } from '../domain/frame-spans.js';
import { framesInFile, maskFit, type SourceWarning } from '../domain/source-warnings.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { EncodeFailure } from './frame-stream.js';

export interface MaskRequest {
  readonly analysis: Analysis;
  readonly maskPath?: string;
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  readonly signal?: AbortSignal;
  /** The source video's frames on the grid (videoFramesOnGrid); absent when unknown. */
  readonly videoFrames?: number;
}

export interface ResolvedMask {
  /** Absent: render without a mask (alpha 255). */
  readonly input?: MaskInput;
  /** Grid frames the mask file holds (framesInFile); set with `input`. */
  readonly frames?: number;
  readonly warnings: readonly SourceWarning[];
}

function unusable(path: string, error: EngineError): ResolvedMask {
  if (error.code === 'ABORTED') throw new EncodeFailure(error);
  const warning: SourceWarning =
    error.code === 'CLIP_NOT_FOUND'
      ? { code: 'MASK_NOT_FOUND', message: `No person mask at ${path}; rendering without one.` }
      : {
          code: 'MASK_UNREADABLE',
          message: `The person mask could not be read (${error.message}); rendering without one.`,
        };
  return { warnings: [warning] };
}

/**
 * Decides how the person mask is used. A missing or unreadable mask never fails the render:
 * the frames come out with alpha 255 and a warning. A mask from an analysis whose
 * `masks.person` is not 'ready' is ignored. A short mask is padded (see maskFit).
 */
export async function resolveMask(probe: SourceProbe, req: MaskRequest): Promise<ResolvedMask> {
  const path = req.maskPath;
  if (path === undefined || req.analysis.masks.person !== 'ready') return { warnings: [] };
  const probed = await probe.probe(path, req.signal);
  if (!probed.ok) return unusable(path, probed.error);
  const { video, durationMs } = probed.value;
  if (video === undefined) {
    const error = { code: 'NO_VIDEO', message: 'the file has no video stream' };
    return unusable(path, error);
  }
  const maskFrames = framesInFile(
    { ...video, durationMs: video.durationMs ?? durationMs },
    req.rate,
  );
  const fit = maskFit({
    maskFrames,
    plan: req.plan,
    ...(req.videoFrames === undefined ? {} : { videoFrames: req.videoFrames }),
  });
  return {
    input: { path, padFrames: fit.padFrames },
    frames: maskFrames,
    warnings: fit.warning === undefined ? [] : [fit.warning],
  };
}
