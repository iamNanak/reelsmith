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
export { personMaskPath } from './domain/media-info.js';
export { MODEL_CATALOG, type ModelEntry } from './domain/model-catalog.js';
// Real adapters, for the mcp composition root.
export { createNodeAnalyzeDeps, defaultModelDirs } from './adapters/node-deps.adapter.js';
// Fakes, for the mcp fake container and tests.
export { createFakeMedia, type FakeClip } from './adapters/fake-media.adapter.js';
export { createFakeSpeech } from './adapters/fake-speech.adapter.js';
export {
  createFakeModelStore,
  createFixedClock,
  createMemoryAnalysisStore,
  createNoopMasker,
} from './adapters/support.adapter.js';
