import type { Result } from '@reelsmith/schema';

/** A program and its arguments. Arguments are always an array; nothing goes through a shell. */
export interface Command {
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  /** Replaces the child's whole environment when set (Node semantics); inherits it otherwise. */
  readonly env?: Record<string, string>;
}

export interface RunOptions {
  /** Abort sends SIGTERM, then SIGKILL if the child is still alive 2 s later. */
  readonly signal?: AbortSignal;
  /** 'pipe' gives the caller a writable `stdin` on the RunningProcess. Default 'ignore'. */
  readonly stdin?: 'ignore' | 'pipe';
  /** Called for each non-empty stderr line (`\n`, `\r\n` or `\r` ends a line). */
  readonly onStderrLine?: (line: string) => void;
}

export interface ProcessOutput {
  readonly exitCode: number;
  readonly stdout: Uint8Array;
  /** The last 64 KB of stderr. */
  readonly stderrTail: string;
}

export type ProcessErrorKind = 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';

export interface ProcessError {
  readonly kind: ProcessErrorKind;
  /** The command line, for messages only. */
  readonly command: string;
  readonly exitCode?: number;
  readonly signal?: string;
  /** The errno code when the program could not start, e.g. "EACCES", "EMFILE". */
  readonly cause?: string;
  readonly stderrTail: string;
}

export interface ProcessExit {
  readonly exitCode: number;
  readonly stderrTail: string;
}

/** A child process the caller streams through (frames in on stdin, bytes out on stdout). */
export interface RunningProcess {
  /** Present only with `stdin: 'pipe'`. Respect `write()` returning false and wait for 'drain'. */
  readonly stdin: NodeJS.WritableStream | null;
  /** Must be consumed, or the child blocks once the pipe buffer is full. */
  readonly stdout: NodeJS.ReadableStream;
  /** Settles once the child has exited and its stdio has closed. */
  done(): Promise<Result<ProcessExit, ProcessError>>;
}

/** How a frame-reading child ended. `partialBytes` > 0: its stdout ended mid-frame. */
export interface FrameReadExit extends ProcessExit {
  readonly partialBytes: number;
}

/**
 * A child whose stdout is read off the calling thread and cut into fixed-size frames, so the
 * child keeps producing while the caller's event loop is busy.
 */
export interface FrameReading {
  /**
   * The frames in order, each a fresh Uint8Array over its own ArrayBuffer that the consumer
   * may keep. Ends at end of output (a trailing partial frame is reported by done()). Leaving
   * the loop early stops the child, and done() then says 'aborted'. Iterate once only.
   */
  frames(): AsyncIterable<Uint8Array>;
  /** As RunningProcess.done(), once the child and the reader thread have both stopped. */
  done(): Promise<Result<FrameReadExit, ProcessError>>;
}

/** Runs external programs. Child stdio is always piped; nothing is inherited. */
export interface ProcessRunner {
  /** Runs to completion and buffers stdout. Exit code 0 is ok; anything else is an error. */
  run(cmd: Command, opts?: RunOptions): Promise<Result<ProcessOutput, ProcessError>>;
  spawn(cmd: Command, opts?: RunOptions): RunningProcess;
}
