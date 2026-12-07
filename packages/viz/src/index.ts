// Public API of @reelsmith/viz. Export only what other packages need.
export type {
  DisplayColor,
  DisplayFont,
  DisplayImage,
  DisplayItem,
  DisplayList,
  DisplayPath,
  DisplayRect,
  DisplayStroke,
  DisplayText,
  ThemeToken,
} from './domain/display-list.js';
export { isDisplayColor } from './domain/display-list.js';
export { DEFAULT_VIZ_FONTS, type ThemeFont, type VizTheme } from './domain/theme.js';
export {
  ENTRY_MS,
  EXIT_MS,
  HOLD_MS,
  LEAD_MS,
  visualActiveRange,
  type MotionTiming,
} from './domain/motion.js';
export { safeBox, type Box } from './domain/safe-area.js';
export { formatForSpeech } from './domain/number-format.js';
export type { VisualTemplate, VizIssue } from './domain/template.js';
export { visualFrame, type VisualFrameRequest } from './application/visual-frame.js';
export { validateVisual, type ValidateVisualOptions } from './application/validate-visual.js';
export { listTemplates } from './application/templates.js';
export { findVisualMoments, type MomentWord } from './application/find-visual-moments.js';
export type { MomentKind, VisualMoment } from './domain/visual-moment.js';
