// Public API of @reelsmith/schema: the edit-plan and analysis contract (v1).
export { err, ok, type Result } from './domain/result.js';
export { MillisecondsSchema, TimeRangeSchema, type TimeRange } from './domain/time.js';
export { AbsolutePathSchema, visibleTextSchema } from './domain/text.js';
export { IdSchema } from './domain/ids.js';
export { WordAnchorSchema, WordIndexSchema, type WordAnchor } from './domain/anchor.js';
export { CanvasSchema, type Canvas } from './domain/canvas.js';
export { CutReasonSchema, CutSchema, type Cut } from './domain/cut.js';
export { CaptionOverrideSchema, CaptionsSchema, type Captions } from './domain/caption.js';
export { AudioPlanSchema, MusicSchema, type AudioPlan } from './domain/audio.js';
export { StyleSchema, type Style } from './domain/style.js';
export { VizLayoutSchema, VizSpecSchema, type VizSpec } from './domain/viz-spec.js';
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
