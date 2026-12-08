import type { Result } from '@reelsmith/schema';

/*
 * encode's process port: the subset of `@reelsmith/platform`'s ProcessRunner that encode uses
 * (0003). The application layer depends on this port only; platform's
 * createNodeProcessRunner() satisfies it structurally (the integration tests pass it in, so
 * `tsc` fails if the shapes drift) and the mcp container wires it.
 */

export interface Command {
  file: string;
  args: readonly string[];
  cwd?: string;
  env?: Record<string, string>;
}

export interface RunOptions {
  /** abort → SIGTERM, then SIGKILL after 2 s. */
  signal?: AbortSignal;
  /** 'pipe' exposes stdin on the running process. */
  stdin?: 'ignore' | 'pipe';
  onStderrLine?: (line: string) => void;
}

export interface ProcessOutput {
  exitCode: number;
  stdout: Uint8Array;
  /** Last 64 KB of stderr. */
  stderrTail: string;
}

export interface ProcessError {
  kind: 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';
  command: string;
  exitCode?: number;
  signal?: string;
  /** errno when spawn failed, e.g. EACCES, EMFILE (0003 revision). */
  cause?: string;
  stderrTail: string;
}

export interface RunningProcess {
  readonly stdin: NodeJS.WritableStream | null;
  readonly stdout: NodeJS.ReadableStream;
  done(): Promise<Result<{ exitCode: number; stderrTail: string }, ProcessError>>;
}

interface FrameReadOptions {
  signal?: AbortSignal;
  /** Every frame is exactly this many bytes. */
  frameBytes: number;
  /** Frames read ahead of the consumer (default 4). */
  ahead?: number;
}

/** stdout read off the main thread and cut into frames (0003, runner port). */
export interface FrameReading {
  /** In order; each frame is a fresh buffer the consumer may keep. Leaving early stops the child. */
  frames(): AsyncIterable<Uint8Array>;
  /** partialBytes > 0: stdout ended mid-frame. */
  done(): Promise<
    Result<{ exitCode: number; stderrTail: string; partialBytes: number }, ProcessError>
  >;
}

export interface ProcessRunner {
  run(cmd: Command, opts?: RunOptions): Promise<Result<ProcessOutput, ProcessError>>;
  /** Streaming: write frames to stdin / read raw stdout with backpressure. */
  spawn(cmd: Command, opts?: RunOptions): RunningProcess;
  /** Streaming frames out of stdout, read on a worker thread so the child never stalls. */
  spawnFrames(cmd: Command, opts: FrameReadOptions): FrameReading;
}
