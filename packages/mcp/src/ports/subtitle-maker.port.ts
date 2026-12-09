import type { Analysis, EditPlan, EngineError, FrameRate, Result } from '@reelsmith/schema';

export type SubtitleFormat = 'srt' | 'vtt';

/** One subtitle file's text, ready to write next to the reel. */
export interface SubtitleFile {
  readonly format: SubtitleFormat;
  readonly text: string;
}

export interface SubtitleRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The finished reel's frame rate and length (from its render report). */
  readonly frameRate: FrameRate;
  readonly durationMs: number;
  /** One file per entry, in this order. */
  readonly formats: readonly SubtitleFormat[];
}

/** Subtitle files for a plan's spoken words. Pure text work: no I/O, so not async. */
export interface SubtitleMaker {
  /** SUBTITLES_EMPTY when the plan keeps no spoken words. */
  make(req: SubtitleRequest): Result<SubtitleFile[], EngineError>;
}
