// Public API of @reelsmith/render. Export only what other packages need.
export {
  createValidateStyleSlots,
  type ValidateStyleSlots,
  type ValidateStyleSlotsDeps,
} from './application/validate-style-slots.js';
export { createAjvSlotValidator } from './adapters/ajv-slot-validator.adapter.js';
export { createFsStyleSource } from './adapters/fs-style-source.adapter.js';
export type { SlotSchemaValidator } from './ports/slot-schema-validator.port.js';
export type { StyleFiles, StyleSource } from './ports/style-source.port.js';
export { createRenderer, type Renderer, type RendererDeps } from './create-renderer.js';
export { loadedCanvasKitHeapBytes } from './adapters/canvaskit-runtime.adapter.js';
export {
  createFontLibrary,
  loadFontAssetManifest,
  type FontLibraryDeps,
} from './create-font-library.js';
export { FONT_KIND } from './domain/font-assets.js';
export type { FontLibrary } from './application/font-lookup.js';
export type {
  FontFamilyInfo,
  FontRequest,
  FontSource,
  ResolvedFont,
} from './domain/font-catalog.js';
export type { FontCategory, FontScript } from './domain/font-library-index.js';
export {
  builtInBrollTransitions,
  createStyleRegistry,
  type BrollTransitionSummary,
  type CaptionPresetSummary,
  type HookPresetSummary,
  type StyleRegistry,
  type StyleSummary,
} from './application/style-registry.js';
export type { RenderFn, RenderRequest } from './application/render-job.js';
export type { BrollMedia, BrollMediaMap } from './domain/broll-media.js';
export type {
  BrollClipFrames,
  BrollClipRequest,
  BrollClipSource,
} from './ports/broll-clip.port.js';
export type { ValidateBroll } from './application/validate-broll.js';
export { brollEntrySounds, sourceMsAt } from './domain/broll-sounds.js';
export type { BrollSounds } from './application/broll-sounds-for.js';
export type { ProgressFn } from './application/render-timeline.js';
export type { FrameCrop, FrameSink, FrameSource, RgbaFrame } from './ports/frame.port.js';
export type { ImageSource, RgbaImage } from './ports/display-list-painter.port.js';
export type { ClipFrameRequest, ClipFrames } from './ports/clip-frames.port.js';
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
  TextHighlight,
  Theme,
  ThemeFont,
  ThemeToken,
  VisualFrameFn,
  VisualFrameRequest,
} from './ports/visual-frames.port.js';
export { COVER_BAND_SHARE, coverBand, type CoverBand } from './domain/cover-band.js';
export { CAPTION_FONT_BOUND_EM, defaultCaptionBox } from './domain/caption-band.js';
export { readLineMetrics, type LineMetrics } from './domain/sfnt-face.js';
export type { StyleCaptionBand } from './application/style-caption-band.js';
export {
  subtitlesFor,
  translationSubtitlesFor,
  type SubtitlesRequest,
  type TranslationSubtitles,
} from './application/subtitles-for.js';
export { formatSrt, formatVtt } from './domain/subtitle-format.js';
export type { SubtitleCue } from './domain/subtitle-cues.js';
export { drawsTranslation } from './domain/caption-segments.js';
export { checkPlanSlotAnchors } from './domain/anchored-slots.js';
export {
  TRANSITION_KINDS,
  type TransitionKind,
  type TransitionMode,
} from './domain/transition-schedule.js';
export type { EmojiFrameFn, EmojiFrameRequest, EmojiPopSpec } from './ports/emoji-frames.port.js';
