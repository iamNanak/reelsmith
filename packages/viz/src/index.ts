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
  ItemTransform,
  RectGradient,
  TextHighlight,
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
export { actionsSlot, type VisualAction } from './domain/steps-slot.js';
export { cubicBezier, ease, type Bezier, type Easing } from './domain/easing.js';
export {
  DEFAULT_MOTION_INTENSITY,
  EASINGS,
  MAX_TRAVEL_SHARE,
  MOTION_INTENSITIES,
  MOTION_TIMING,
  STAGGER_CAP_MS,
  motionTiming,
  staggerOffset,
  type BrollEntranceTiming,
  type CaptionWordTiming,
  type ElementTiming,
  type EmojiPopTiming,
  type MotionElement,
  type MotionIntensity,
  type MotionTable,
  type OverlayTiming,
} from './domain/motion-timing.js';
export { ENTRANCE_NAMES, type EntranceName } from './domain/entrances.js';
export { entranceSlot } from './domain/slots.js';
export { pictureItems, pictureSlot, type Picture } from './domain/picture.js';
export { glyphItems, glyphSlot, parseGlyph, type Glyph } from './domain/glyph.js';
export { safeBox, type Box } from './domain/safe-area.js';
export {
  faceCircleCaptionLimit,
  faceCircleGeometry,
  type FaceCircleGeometry,
} from './domain/face-circle.js';
export { formatForSpeech } from './domain/number-format.js';
export type { VisualTemplate, VizIssue } from './domain/template.js';
export { visualFrame, type VisualFrameRequest } from './application/visual-frame.js';
export type { MotionFamily } from './domain/motion-family.js';
export { validateVisual, type ValidateVisualOptions } from './application/validate-visual.js';
export { listTemplates } from './application/templates.js';
export { findVisualMoments, type MomentWord } from './application/find-visual-moments.js';
export type { MomentKind, VisualMoment } from './domain/visual-moment.js';
export { EMOJI_TABLE, tableEmojis, type EmojiRow } from './domain/emoji-keywords.js';
export {
  EMOJI_MIN_GAP_MS,
  emojiCode,
  emojiRowFor,
  pickEmojiPops,
  type EmojiOverride,
  type EmojiPickOptions,
  type EmojiPop,
  type EmojiWord,
} from './domain/emoji-moments.js';
export {
  EMOJI_KIND,
  EMOJI_PACK_ID,
  emojiAssetManifest,
  emojiFileName,
  packEmojis,
} from './domain/emoji-assets.js';
export {
  EMOJI_POP_MS,
  emojiPopFrame,
  emojiPopRange,
  type EmojiFrameRequest,
} from './application/emoji-pop.js';
export { findIcons, type IconMatch } from './domain/icons/find-icons.js';
export {
  countdownTiming,
  END_HOLD_MS,
  type CountdownTiming,
} from './templates/countdown/countdown-timing.js';
export {
  SourceCardSlots,
  type FractionBox,
  type SourceCardData,
} from './templates/source-card/slots.schema.js';
