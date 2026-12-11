import type { Analysis, Canvas, EditPlan, EngineError, FrameRate, Result } from '@reelsmith/schema';
import type { RenderLook } from '../domain/render-look.js';
import type { ProgressFn } from './clip-analyzer.port.js';

/** The finished reel the project is built from (its first canvas, from the render report). */
interface ProjectReel {
  readonly path: string;
  readonly canvas: Canvas;
  readonly frameRate: FrameRate;
  readonly durationMs: number;
}

export interface ProjectTimelinesRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly reel: ProjectReel;
  /** The overlay file to place on track 2; absent leaves track 2 empty. */
  readonly overlayPath?: string;
}

/** Both editor timelines' text, ready to write beside the reel. */
interface ProjectTimelines {
  readonly fcpxml: string;
  readonly xmeml: string;
}

export interface OverlayRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly canvas: Canvas;
  /** Final `.mov` path; `<outPath>.part` is written first and renamed when verified. */
  readonly outPath: string;
  /**
   * The reel's social look: emoji pops and flash transitions draw on the overlay; auto colour
   * and the transitions that move the footage stay in the cut on track 1.
   */
  readonly look?: RenderLook;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/**
 * The reel's edit for pro editors. `timelines` is pure text work (FCPXML 1.10 and Premiere
 * xmeml 4: the kept spans of the source, the overlay on track 2, captions as switched-off
 * titles). `renderOverlay` re-runs render's passes graphics-only into ProRes 4444 with alpha:
 * ABORTED on cancel, DISK_FULL, ENCODE_FAILED, OUTPUT_INVALID, CLIP_NOT_FOUND.
 */
export interface ProjectExporter {
  timelines(req: ProjectTimelinesRequest): ProjectTimelines;
  renderOverlay(req: OverlayRequest): Promise<Result<{ outputPath: string }, EngineError>>;
}
