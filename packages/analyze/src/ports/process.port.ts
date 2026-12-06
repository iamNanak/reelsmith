import type { Result } from '@reelsmith/schema';

// TEMPORARY: mirrors the ProcessRunner of @reelsmith/platform (docs/decisions/0003) so analyze
// can run tools before platform lands. Replace with platform's types when it is on main.

export interface Command {
  readonly file: string;
  readonly args: readonly string[];
}

export interface RunOptions {
  readonly signal?: AbortSignal;
}

export interface ProcessOutput {
  readonly exitCode: number;
  readonly stdout: Uint8Array;
  readonly stderrTail: string;
}

export interface ProcessError {
  readonly kind: 'not-found' | 'not-executable' | 'exit' | 'signal' | 'aborted';
  readonly command: string;
  readonly exitCode?: number;
  readonly signal?: string;
  readonly stderrTail: string;
}

export interface ProcessRunner {
  run(cmd: Command, opts?: RunOptions): Promise<Result<ProcessOutput, ProcessError>>;
}
