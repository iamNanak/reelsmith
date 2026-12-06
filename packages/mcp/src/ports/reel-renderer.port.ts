import type { Analysis, EditPlan, EngineError, RenderReport, Result } from '@reelsmith/schema';
import type { ProgressFn } from './clip-analyzer.port.js';

export interface RenderRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Final MP4 path. The renderer writes `<outPath>.part` and renames it when verified. */
  readonly outPath: string;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/**
 * Plan + analysis → finished MP4. The real adapter joins @reelsmith/render (createRenderer)
 * with @reelsmith/encode (openSourceFrames, openReelEncoder) in the container.
 * Abort returns `ABORTED`; a full disk returns `DISK_FULL`.
 */
export interface ReelRenderer {
  render(req: RenderRequest): Promise<Result<RenderReport, EngineError>>;
}
