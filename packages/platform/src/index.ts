// Public API of @reelsmith/platform: shared process and file-system adapters.
export { nextFreeName } from './domain/next-free-name.js';
export type {
  Command,
  FrameReadExit,
  FrameReading,
  FrameReadOptions,
  ProcessError,
  ProcessErrorKind,
  ProcessExit,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from './ports/process-runner.port.js';
export { createNodeProcessRunner } from './adapters/node-process-runner.adapter.js';
export type { WorkFs } from './ports/work-fs.port.js';
export { createNodeWorkFs } from './adapters/node-work-fs.adapter.js';
export { findBinary } from './adapters/find-binary.adapter.js';
// On-demand assets (fonts, models, music): manifests, the store port and its Node adapter.
export {
  checkManifest,
  downloadBytes,
  formatBytes,
  installedBytes,
  type AssetArchive,
  type AssetEntry,
  type AssetFile,
  type AssetKind,
  type AssetManifest,
} from './domain/asset-manifest.js';
export { installCall, notInstalled } from './domain/asset-errors.js';
export type {
  AssetFinisher,
  AssetProgress,
  AssetState,
  AssetStatus,
  AssetStore,
  EnsureOptions,
  EnsureReport,
} from './ports/asset-store.port.js';
export {
  defaultAssetsDir,
  defaultModelsDir,
  type AssetDirOptions,
} from './adapters/asset-dirs.adapter.js';
export {
  createNodeAssetStore,
  type NodeAssetStoreOptions,
} from './adapters/node-asset-store.adapter.js';
export {
  ASSET_USER_AGENT,
  createNodeHttpClient,
  type HttpClient,
  type HttpClientOptions,
} from './adapters/http-get.adapter.js';
// Colour rules shared by encode and analyze stills (pure).
export {
  inputMatrix,
  stillColour,
  STILL_SCALE_FLAGS,
  toBt709Steps,
  type ColourMatrix,
  type ColourStep,
  type StillColour,
  type StillScaleColour,
  type StreamColour,
} from './domain/still-colour.js';
