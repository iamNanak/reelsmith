// Public API of @reelsmith/platform: shared process and file-system adapters.
export { nextFreeName } from './domain/next-free-name.js';
export type {
  Command,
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
