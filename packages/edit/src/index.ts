// Public API of @reelsmith/edit: edit commands with apply/undo and a history (Phase 2, P2-6).
// Turning the user's plain words into these calls is the agent's job, not this package's.
export type { EditCommand, EditStep } from './domain/edit-command.js';
export { prepareEdit, type SliceEdit } from './domain/slice-command.js';
export type { PlanSlices, SliceKey } from './domain/plan-slices.js';
export {
  buildComposite,
  compositeCommand,
  type CompositeEdit,
} from './domain/composite-command.js';
export { addCut, removeCut, retimeCut } from './domain/commands/cut.command.js';
export {
  clearCaptionOverride,
  clearCaptionReplace,
  setCaptionEmphasis,
  setCaptionOverride,
  setCaptionReplace,
  setCaptionsEnabled,
} from './domain/commands/caption.command.js';
export {
  clearCaptionTweaks,
  setCaptionPreset,
  setCaptionTweaks,
} from './domain/commands/caption-preset.command.js';
export {
  clearCaptionTranslation,
  clearCaptionTranslations,
  setCaptionTranslation,
  setCaptionTranslations,
  setCaptionTranslationShow,
} from './domain/commands/caption-translation.command.js';
export { clearStyleSlot, setStyleSlot, swapStyle } from './domain/commands/style.command.js';
export {
  addVisual,
  removeVisual,
  updateVisual,
  type VisualChanges,
} from './domain/commands/visual.command.js';
export {
  addBroll,
  removeBroll,
  updateBroll,
  type BrollChanges,
} from './domain/commands/broll.command.js';
export { addStage, removeStage } from './domain/commands/stage.command.js';
export { addCameraMove, removeCameraMove } from './domain/commands/camera.command.js';
export { addSfx, clearMusic, removeSfx, setMusic } from './domain/commands/audio.command.js';
export { clearGrade, setCanvases, setGrade, setReframe } from './domain/commands/look.command.js';
export {
  EditHistory,
  type EditHistoryOptions,
  type EditOutcome,
  type HistoryEntry,
} from './application/edit-history.js';
