// Public API of @reelsmith/analyze. Export only what other packages need.
export {
  createAnalyzer,
  type AnalyzeRequest,
  type Analyzer,
  type ProgressFn,
} from './application/analyze-clip.js';
export {
  DEFAULT_SETTINGS,
  type AnalyzeDeps,
  type AnalyzeSettings,
} from './application/analyze-deps.js';
export { MAX_CLIP_MS, personMaskPath } from './domain/media-info.js';
export {
  FACE_DETECTION_MODEL,
  MODEL_CATALOG,
  SELFIE_SEGMENTATION_MODEL,
  type ModelEntry,
} from './domain/model-catalog.js';
export { MODEL_KIND, modelAssetId, modelAssetManifest } from './domain/model-assets.js';
export { FACE_TRACK_FILE } from './domain/face-track.js';
// Why the suggested cuts are what they are (best takes, hidden restarts, optional pace cuts).
export { CUT_NOTES_FILE, CutNotesSchema, type CutNotes } from './domain/cut-notes.js';
// Story mode (P2-10): a script read at a fixed pace becomes an ordinary analysis. Pure.
export {
  COMMA_PAUSE_MS,
  DEFAULT_WPM,
  MAX_WPM,
  MIN_WPM,
  paceScript,
  scriptLanguage,
  SENTENCE_PAUSE_MS,
  STORY_LEAD_IN_MS,
  STORY_TAIL_MS,
  type PacedScript,
} from './domain/script-pace.js';
export { spokenWordCount } from './domain/spoken-length.js';
export {
  asStoryAnalysis,
  buildStoryAnalysis,
  storyMediaInfo,
  type StoryAnalysisInput,
  type StoryBackdropFacts,
} from './domain/story-analysis.js';
export type { FaceTracker, FaceTrackRequest } from './ports/face.port.js';
// Shots and keyframes for the clip finder: scdet cuts, best-face keyframes, shots.json.
export {
  createShotScanner,
  type ShotScanDeps,
  type ShotScanner,
  type ShotScanRequest,
} from './application/scan-shots.js';
// scdet arguments and output parsing, for the mcp's footage miner (the user's own B-roll).
export { sceneDetectArgs } from './domain/shot-args.js';
export {
  KEYFRAMES_DIR,
  parseSceneChanges,
  SHOTS_FILE,
  type Keyframe,
  type Shot,
  type ShotsFile,
} from './domain/shots.js';
export type { SceneDescriber, ShotDetector, ShotStore } from './ports/shots.port.js';
// Loudness per 50 ms for the clip finder's Energy grade: loudness.json.
export {
  createLoudnessScanner,
  type LoudnessScanner,
  type LoudnessScanRequest,
} from './application/scan-loudness.js';
export { LOUDNESS_FILE, type LoudnessFile } from './domain/loudness.js';
export type { LoudnessDecoder, LoudnessStore } from './ports/loudness.port.js';
export type { FrameText, TextFinder, TextFindRequest } from './ports/support.port.js';
// Real adapters, for the mcp composition root.
export {
  createNodeAnalyzeDeps,
  createNodeLoudnessScanner,
  createNodeShotScanner,
  defaultModelDirs,
} from './adapters/node-deps.adapter.js';
// ONNX Runtime adapters (person masks on every OS, face track), for P2-7 to wire.
export {
  createNodeOnnxAdapters,
  type OnnxAdapterOptions,
  type OnnxAdapters,
} from './adapters/onnx-deps.adapter.js';
export {
  createAppleVisionTextFinder,
  createNoopTextFinder,
  type AppleVisionTextDeps,
} from './adapters/apple-vision-text.adapter.js';
export { findVisionHelper } from './adapters/vision-helper.js';
export { parseTextLines } from './domain/frame-text.js';
// Fakes, for the mcp fake container and tests.
export { createFakeMedia, type FakeClip } from './adapters/fake-media.adapter.js';
export { createFakeSpeech } from './adapters/fake-speech.adapter.js';
export { createFakeShotDetector, createMemoryShotStore } from './adapters/shots.adapter.js';
export { createMemoryLoudnessStore } from './adapters/loudness.adapter.js';
export {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
  createNoopMasker,
} from './adapters/support.adapter.js';
