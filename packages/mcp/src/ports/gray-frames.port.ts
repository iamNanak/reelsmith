import type { GrayFrame } from '@reelsmith/clone';
import type { EngineError, Result } from '@reelsmith/schema';

export interface GrayFrameRequest {
  readonly path: string;
  readonly atMs: readonly number[];
  /** Every frame is the picture's centre at this shape, scaled to this size. */
  readonly width: number;
  readonly height: number;
  readonly signal?: AbortSignal;
}

/**
 * Small 8-bit grey frames of a video, one per time, for the burned-in caption check. Times that
 * cannot be read are left out, so fewer frames may come back. Codes: TOOL_MISSING, ABORTED.
 */
export interface GrayFrameSampler {
  sample(req: GrayFrameRequest): Promise<Result<GrayFrame[], EngineError>>;
}
