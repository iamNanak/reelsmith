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
