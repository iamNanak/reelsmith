import {
  buildTimeline,
  engineError,
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { buildSubtitleCues, type SubtitleCue } from '../domain/subtitle-cues.js';

export interface SubtitlesRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** The finished reel's frame rate (`report.frameRate`). */
  readonly frameRate: FrameRate;
  /** The finished reel's length (`report.durationMs`). */
  readonly durationMs: number;
}

/**
 * Subtitle cues for a plan: its kept words after cuts, overrides and the caption dictionary, in
 * output time. Pure text work. It ignores `captions.enabled` and the style (subtitles are wanted
 * even when no captions are drawn) and never changes letter case.
 */
export function subtitlesFor(req: SubtitlesRequest): Result<readonly SubtitleCue[], EngineError> {
  const timeline = buildTimeline(req.plan, req.analysis);
  const cues = buildSubtitleCues(timeline.words, req.frameRate, { durationMs: req.durationMs });
  if (cues.length > 0) return ok(cues);
  return err(
    engineError(
      'SUBTITLES_EMPTY',
      'The plan keeps no spoken words, so there is nothing to put in a subtitle file.',
      'Keep some speech in the plan (check cuts), then export again.',
    ),
  );
}
