// Public API of @reelsmith/encode. Export only what other packages need.
export { createEncode, type Encode, type EncodeDeps } from './encode.js';
export type { ProgressFn, ProgressInfo } from './application/output-checks.js';
export type {
  SourceReelRequest,
  SourceReelResult,
  SourceReelWarning,
} from './application/encode-source-reel.js';
export type {
  FrameSource,
  RgbaFrame,
  SourceFramesRequest,
} from './application/open-source-frames.js';
export type { FrameCrop } from './application/reframe-source.js';
export type { FaceTrackReader } from './ports/face-track-reader.port.js';
export type { GrabbedFrame, GrabFramesRequest } from './application/grab-frames.js';
export type { ClipFrameRequest, ClipFrames, ClipImage } from './application/open-clip-frames.js';
export type { ClipInfo, InspectClipRequest } from './application/inspect-clip.js';
export type { ReelEncoderRequest } from './application/open-reel-encoder.js';
export type { OverlayEncoderRequest } from './application/open-overlay-encoder.js';
export type { DraftEncoderRequest, DraftSink } from './application/open-draft-encoder.js';
export { draftSize, type DraftScale } from './domain/draft-command.js';
export { draftMime } from './domain/encoder-args.js';
export {
  AUDIO_MASTER_MIME,
  type ReelAudioMaster,
  type ReelAudioRequest,
} from './application/render-reel-audio.js';
/** The reel's cut as editor timelines (FCPXML 1.10, Premiere xmeml 4): pure text. */
export { projectFiles, type ProjectFiles } from './domain/interchange/project-files.js';
export type {
  ProjectCaption,
  ProjectOverlay,
  ProjectRequest,
  ProjectSource,
} from './domain/interchange/project-layout.js';
export type {
  BackdropLength,
  BackdropRequest,
  BackdropResult,
} from './application/make-backdrop.js';
export type { FrameSink } from './application/reel-sink.js';
export type {
  ShareCopyRequest,
  ShareCopyResult,
  ShareWarning,
  ShareWarningCode,
} from './application/encode-share-copy.js';
export { SHARE_LIMIT_BYTES } from './domain/share-copy.js';
export type { CutSpanRequest, CutSpanResult } from './application/cut-span.js';
export type { CutMode } from './domain/cut-span.js';
export { EncodeFailure } from './application/frame-stream.js';
export type { ToolchainInfo } from './domain/toolchain.js';
export type { HdrStrategy, ColourWarning } from './domain/colour-steps.js';
export type { SourceWarning, SourceWarningCode } from './domain/source-warnings.js';
export type { ReelMusic, VoiceSpec } from './domain/reel-audio.js';
export type { EnhanceStrength } from './domain/voice-chain.js';
export type { CensorMode } from './domain/censor-chain.js';
export type {
  Command,
  ProcessError,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from './ports/process-runner.port.js';
export type { OutputFs } from './ports/output-fs.port.js';
/** OutputFs on platform's WorkFs (+ rename) for the mcp container. Runner: platform's. */
export { createNodeOutputFs } from './adapters/node-output-fs.adapter.js';
export type { AudioWarning } from './application/reel-assets.js';
export type { AssetError, AssetErrorCode } from './domain/asset-index.js';
export type { AssetLibrary } from './ports/asset-library.port.js';
/** LUTs + SFX by id from a folder (default: the bundled CC0 `packages/encode/assets`). */
export {
  BUNDLED_ASSETS_DIR,
  createFolderAssetLibrary,
} from './adapters/folder-asset-library.adapter.js';
/** Music catalogue (CC0, fetched on demand): what is listed, what is installed, where it is. */
export type { MusicLibrary, MusicTrackStatus } from './ports/music-library.port.js';
export type { MusicMood, MusicTrack } from './domain/music-catalog.js';
export {
  CLEAR_BEAT_STRENGTH,
  hasClearBeat,
  musicBeatTimes,
  planMusicBeats,
  snapToBeat,
  type PlacedMusic,
  type PlanBeat,
  type TrackBeat,
} from './domain/music-beats.js';
export {
  MUSIC_KIND,
  musicAssetId,
  musicAssetManifest,
  musicInstallCall,
} from './domain/music-assets.js';
export {
  createFolderMusicLibrary,
  readMusicCatalog,
  type FolderMusicLibraryOptions,
} from './adapters/folder-music-library.adapter.js';
export {
  createMusicFinisher,
  findMusicTools,
  type MusicFinisherOptions,
  type MusicTools,
} from './adapters/music-finisher.adapter.js';
export type { BrollProbeRequest } from './application/probe-broll.js';
export type { BrollMediaFacts } from './domain/broll-media.js';
export type { BrollClipFrames, RgbaImage } from './application/open-broll-clip.js';
export type { BrollClipRequest, BrollFit } from './domain/broll-clip-command.js';
export type { FileHead } from './ports/file-head.port.js';
export type { OutputWarning, OutputWarningCode } from './domain/output-qa.js';
export {
  DEFAULT_SFX_LEVELS,
  LOUDNESS_CALIBRATION_DB,
  roleOf,
  voiceLoudnessAt,
  voiceMatchedGainDb,
  voicePeakDb,
  type SfxLevels,
  type SfxRole,
  type Voice,
} from './domain/sfx-levels.js';
export { activeLoudness, kWeight } from './domain/k-loudness.js';
export { measureVoice } from './application/level-sounds.js';
