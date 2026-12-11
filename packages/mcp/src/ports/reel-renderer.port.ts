import type {
  Analysis,
  Canvas,
  EditPlan,
  EngineError,
  RenderReport,
  Result,
} from '@reelsmith/schema';
import type { VoiceRequest } from '../domain/render-options.js';
import type { RenderLook } from '../domain/render-look.js';
import type { ProgressFn } from './clip-analyzer.port.js';

export interface RenderRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Final MP4 path. The renderer writes `<outPath>.part` and renames it when verified. */
  readonly outPath: string;
  /** Which of the plan's canvases this file is; the plan's first when absent. */
  readonly canvas?: Canvas;
  /** Voice clean-up and censored words for encode's speech chain. */
  readonly voice?: VoiceRequest;
  /** Emoji pops, cut transitions and auto colour (render-look.ts); absent adds none. */
  readonly look?: RenderLook;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/**
 * Plan + analysis → one finished MP4 for one canvas (the render worker calls it per canvas). The real adapter joins @reelsmith/render (createRenderer)
 * with @reelsmith/encode (openSourceFrames, openReelEncoder) in the container.
 * Abort returns `ABORTED`; a full disk returns `DISK_FULL`.
 */
export interface ReelRenderer {
  render(req: RenderRequest): Promise<Result<RenderReport, EngineError>>;
}
