// Public API of @reelsmith/encode. Export only what other packages need.
export { createEncode, type Encode, type EncodeDeps } from './encode.js';
export type { ProgressFn, ProgressInfo } from './application/output-checks.js';
export type { SourceReelRequest, SourceReelResult } from './application/encode-source-reel.js';
export type {
  FrameSource,
  RgbaFrame,
  SourceFramesRequest,
} from './application/open-source-frames.js';
export type { ReelEncoderRequest } from './application/open-reel-encoder.js';
export type { FrameSink } from './application/reel-sink.js';
export { EncodeFailure } from './application/frame-stream.js';
export type { ToolchainInfo } from './domain/toolchain.js';
export type { HdrStrategy, ColourWarning } from './domain/colour-steps.js';
export type { ReelMusic } from './domain/reel-audio.js';
export type {
  Command,
  ProcessError,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
  RunOptions,
} from './ports/process-runner.port.js';
export type { OutputFs } from './ports/output-fs.port.js';
// TEMPORARY until @reelsmith/platform lands; the lead swaps these for platform's adapters.
export { createNodeProcessRunner } from './adapters/node-process-runner.adapter.js';
export { createNodeOutputFs } from './adapters/node-output-fs.adapter.js';
