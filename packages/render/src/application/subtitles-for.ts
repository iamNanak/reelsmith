import {
  buildTimeline,
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type FrameRate,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { segmentBoundaries, sortSegments } from '../domain/caption-segments.js';
import { buildSubtitleCues, type SubtitleCue } from '../domain/subtitle-cues.js';
import { buildTranslationCues } from '../domain/subtitle-translation-cues.js';

export interface SubtitlesRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The finished reel's frame rate (`report.frameRate`). */
  readonly frameRate: FrameRate;
  /** The finished reel's length (`report.durationMs`). */
  readonly durationMs: number;
}

/** The translation file's cues, its language (`captions.translation.lang`) and its warnings. */
export interface TranslationSubtitles {
  readonly lang: string;
  readonly cues: readonly SubtitleCue[];
  /** `SUBTITLE_CUE_LONG` for each segment over 7 s or two lines of 42 graphemes. */
  readonly warnings: readonly PlanIssue[];
}

/**
 * Subtitle cues for a plan: its kept words after cuts, overrides and the caption dictionary, in
 * output time. Pure text work. It ignores `captions.enabled` and the style (subtitles are wanted
 * even when no captions are drawn) and never changes letter case. When the plan has a
 * translation (shown or not), cues break at its segment boundaries so both files line up.
 */
export function subtitlesFor(req: SubtitlesRequest): Result<readonly SubtitleCue[], EngineError> {
  const timeline = buildTimeline(req.plan, req.analysis);
  const segments = req.plan.captions.translation?.segments;
  const boundaries = segments === undefined ? [] : segmentBoundaries(sortSegments(segments));
  const opts = { durationMs: req.durationMs, boundaries };
  const cues = buildSubtitleCues(timeline.words, req.frameRate, opts);
  if (cues.length > 0) return ok(cues);
  return err(
    engineError(
      'SUBTITLES_EMPTY',
      'The plan keeps no spoken words, so there is nothing to put in a subtitle file.',
      'Keep some speech in the plan (check cuts), then export again.',
    ),
  );
}

/**
 * Cues for the translation file (`captions.translation`): one per segment that keeps a word.
 * SUBTITLES_NO_TRANSLATION when the plan has none, SUBTITLES_EMPTY when every segment is cut.
 */
export function translationSubtitlesFor(
  req: SubtitlesRequest,
): Result<TranslationSubtitles, EngineError> {
  const translation = req.plan.captions.translation;
  if (translation === undefined) return err(noTranslation());
  const { words } = buildTimeline(req.plan, req.analysis);
  const { segments, lang } = translation;
  const made = buildTranslationCues({
    words,
    segments,
    rate: req.frameRate,
    durationMs: req.durationMs,
  });
  if (made.cues.length > 0) return ok({ lang, ...made });
  return err(
    engineError(
      'SUBTITLES_EMPTY',
      'Every word the translation covers is cut, so there is nothing to put in the translation file.',
      'Check captions.translation against the cuts, or call export_subtitles without translation.',
    ),
  );
}

function noTranslation(): EngineError {
  return engineError(
    'SUBTITLES_NO_TRANSLATION',
    'The plan has no captions.translation, so there is no translation file to write.',
    'Add captions.translation with revise (set_caption_translations), render, and export again; or call export_subtitles without translation.',
  );
}
