// Public API of @reelsmith/clone. Export only what other packages need.
export {
  createCloner,
  type Cloner,
  type LearnedStyle,
  type LearnStyleRequest,
  type ReelSummary,
} from './application/learn-style.js';
export {
  DEFAULT_CLONE_SETTINGS,
  type CloneDeps,
  type CloneSettings,
} from './application/clone-deps.js';
export type {
  CaptionLine,
  CaptionTextReader,
  CaptionTextReading,
  CaptionTextRequest,
} from './ports/caption-text.port.js';
export type {
  AudioDecodeRequest,
  AudioDecoder,
  FrameSampleRequest,
  FrameSampler,
  ReelFacts,
  ReelProbe,
  SceneScorer,
} from './ports/reel-media.port.js';
export type { SceneScore } from './domain/cut-detect.js';
export type { Pcm } from './domain/tempo.js';
export { measureBeatGrid, type BeatGrid, type BeatGridOptions } from './domain/beat-grid.js';
export {
  findTextBands,
  strongestBand,
  type GrayFrame,
  type TextBand,
} from './domain/text-bands.js';
// Real adapters, for the mcp composition root.
export { createNodeCloneDeps, type NodeCloneOptions } from './adapters/node-deps.adapter.js';
export { createUnavailableCaptionText } from './adapters/unavailable-caption-text.adapter.js';
// Fakes, for the mcp fake container and tests.
export {
  createFakeCaptionText,
  createFakeReelMedia,
  type FakeReel,
  type FakeReelMedia,
} from './adapters/fake-reel-media.adapter.js';
