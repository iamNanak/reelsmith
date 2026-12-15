import type { GrayFrame } from '@reelsmith/clone';
import type { EngineError, Result } from '@reelsmith/schema';

export interface GrayFrameRequest {
  readonly path: string;
  readonly atMs: readonly number[];
  /** Every frame is scaled to exactly this size (the picture is squeezed, not cropped). */
  readonly width: number;
  readonly height: number;
  readonly signal?: AbortSignal;
}

/**
 * Small 8-bit grey frames of a video, one per time, for the burned-in caption check.
 * Codes: TOOL_MISSING, INPUT_CORRUPT, ABORTED.
 */
export interface GrayFrameSampler {
  sample(req: GrayFrameRequest): Promise<Result<GrayFrame[], EngineError>>;
}
