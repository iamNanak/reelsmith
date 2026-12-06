export { err, ok, type Result } from './domain/result.js';
export { MillisecondsSchema, TimeRangeSchema, type TimeRange } from './domain/time.js';
export { CanvasSchema, type Canvas } from './domain/canvas.js';
export { CutReasonSchema, CutSchema, type Cut } from './domain/cut.js';
export {
  CaptionTrackSchema,
  CaptionWordSchema,
  type CaptionTrack,
  type CaptionWord,
} from './domain/caption.js';
export {
  VizLayoutSchema,
  VizSpecSchema,
  WordAnchorSchema,
  type VizSpec,
} from './domain/viz-spec.js';
export { CameraMoveKindSchema, CameraMoveSchema, type CameraMove } from './domain/camera.js';
export { AudioPlanSchema, MusicSchema, SoundEffectSchema, type AudioPlan } from './domain/audio.js';
export {
  EDIT_PLAN_VERSION,
  EditPlanSchema,
  SourceSchema,
  type EditPlan,
  type EditPlanInput,
} from './domain/edit-plan.js';
export { parseEditPlan } from './domain/parse-edit-plan.js';
