// Public API of @reelsmith/schema: the edit-plan and analysis contract (v1).
export { err, ok, type Result } from './domain/result.js';
export { MillisecondsSchema, TimeRangeSchema, type TimeRange } from './domain/time.js';
export { AbsolutePathSchema, visibleTextSchema } from './domain/text.js';
export { IdSchema } from './domain/ids.js';
export { WordAnchorSchema, WordIndexSchema, type WordAnchor } from './domain/anchor.js';
export { CanvasSchema, canvasSize, type Canvas, type CanvasSize } from './domain/canvas.js';
export { CutReasonSchema, CutSchema, type Cut } from './domain/cut.js';
export {
  CaptionOverrideSchema,
  CaptionReplaceSchema,
  CaptionTweaksSchema,
  CaptionsSchema,
  type CaptionReplace,
  type CaptionTweaks,
  type Captions,
} from './domain/caption.js';
export {
  CaptionTranslationSchema,
  CaptionTranslationSegmentSchema,
  type CaptionTranslation,
  type CaptionTranslationSegment,
} from './domain/caption-translation.js';
export {
  applyReplacements,
  replaceRuleKey,
  replaceWordKey,
  type ReplacedSpan,
  type ReplaceRule,
  type ReplaceWord,
} from './domain/caption-replace.js';
export {
  AudioPlanSchema,
  MusicSchema,
  SfxSchema,
  type AudioPlan,
  type Sfx,
} from './domain/audio.js';
export { StyleSchema, type Style } from './domain/style.js';
export { VizLayoutSchema, VizSpecSchema, type VizSpec } from './domain/viz-spec.js';
export { VisualSchema, type Visual } from './domain/visual.js';
export {
  BROLL_COVERING_LAYOUTS,
  BROLL_HOOK_LAYOUTS,
  BROLL_LAYOUTS,
  BROLL_MAX_ITEMS,
  BROLL_MAX_UPSCALE,
  BROLL_MIN_HOLD_MS,
  BROLL_MIN_MS,
  BROLL_PICTURE_COUNTS,
  BROLL_SPLIT_FIRST_CHANGE_MS,
  BrollItemSchema,
  BrollLayoutSchema,
  brollSources,
  brollWaitsForHook,
  type BrollItem,
  type BrollLayout,
  type BrollSource,
} from './domain/broll.js';
export { brollIssues, type BrollCheckInput } from './domain/analysis-check-broll.js';
export {
  STAGE_MAX_ITEMS,
  STAGE_POSITIONS,
  StageSchema,
  type Stage,
  type StagePosition,
} from './domain/stage.js';
export { stageIssues, type StageCheckInput } from './domain/analysis-check-stage.js';
export { SPLIT_SEAM_PX, splitActiveRange, splitRow } from './domain/split-layout.js';
export {
  ACCENT_KINDS,
  ACCENT_LENGTH_MS,
  ACCENT_SCALES,
  CameraMoveSchema,
  CameraSchema,
  CameraTargetSchema,
  isAccentKind,
  PUNCH_LEAD_MS,
  type AccentKind,
  type Camera,
  type CameraMove,
} from './domain/camera.js';
export {
  GRADE_FADE_MS,
  GradeRangeSchema,
  GradeSchema,
  type Grade,
  type GradeRange,
} from './domain/grade.js';
export { gradeRangeTimes, type GradeRangeTime } from './domain/grade-range-times.js';
export {
  FACE_TRACK_VERSION,
  FaceBoxSchema,
  FaceTrackSchema,
  type FaceBox,
  type FaceTrack,
} from './domain/face-track.js';
export {
  STYLE_PROFILE_VERSION,
  StyleProfileSchema,
  type StyleProfile,
} from './domain/style-profile.js';
export {
  EDIT_PLAN_VERSION,
  EditPlanSchema,
  SourceSchema,
  type EditPlan,
  type EditPlanInput,
} from './domain/edit-plan.js';
export {
  ANALYSIS_VERSION,
  AnalysisSchema,
  MediaInfoSchema,
  TranscriptSchema,
  TranscriptWordSchema,
  type Analysis,
  type AnalysisInput,
  type TranscriptWord,
} from './domain/analysis.js';
export { formatPath, hasErrors, type PlanIssue } from './domain/issues.js';
export { closestKey, editDistance } from './domain/did-you-mean.js';
export { engineError, type EngineError } from './domain/engine-error.js';
export {
  chooseFrameRate,
  frameRateToFps,
  FrameRateSchema,
  type FrameRate,
  type FrameRateFacts,
} from './domain/frame-rate.js';
export { RenderReportSchema, type RenderReport } from './domain/engine-report.js';
export { parseEditPlan } from './domain/parse-edit-plan.js';
export { checkPlanAgainstAnalysis } from './domain/check-plan-against-analysis.js';
export { buildTimeline, resolveAnchor, toOutputMs } from './domain/build-timeline.js';
export type { Timeline, TimelineSegment, TimelineWord } from './domain/timeline.js';
