import type {
  Analysis,
  EditPlan,
  EngineError,
  FrameRate,
  PlanIssue,
  Result,
} from '@reelsmith/schema';

export type SubtitleFormat = 'srt' | 'vtt';

/** One subtitle file's text, ready to write next to the reel. */
export interface SubtitleFile {
  readonly format: SubtitleFormat;
  readonly text: string;
  /** Set on a translation file: `captions.translation.lang`, which names it (`take1.en.srt`). */
  readonly lang?: string;
}

export interface SubtitleRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The finished reel's frame rate and length (from its render report). */
  readonly frameRate: FrameRate;
  readonly durationMs: number;
  /** One file per entry, in this order. */
  readonly formats: readonly SubtitleFormat[];
  /** Also one translation file per format, after the spoken ones (`captions.translation`). */
  readonly translation?: boolean;
}

/** The files to write and the warnings that did not stop them (SUBTITLE_CUE_LONG). */
export interface SubtitleSet {
  readonly files: SubtitleFile[];
  readonly warnings: PlanIssue[];
}

/** Subtitle files for a plan's spoken words. Pure text work: no I/O, so not async. */
export interface SubtitleMaker {
  /**
   * SUBTITLES_EMPTY when the plan (or, with `translation`, its translation) keeps no words;
   * SUBTITLES_NO_TRANSLATION for `translation: true` on a plan without `captions.translation`.
   * All or nothing: an error means no file should be written.
   */
  make(req: SubtitleRequest): Result<SubtitleSet, EngineError>;
}
