// The only place the harness starts external programs (ffmpeg, ffprobe). Check logic stays pure.
import { execFile, spawnSync } from 'node:child_process';
import { err, ok, type Result } from '@reelsmith/schema';

export interface ToolRun {
  readonly bin: string;
  readonly args: readonly string[];
  readonly timeoutMs?: number;
}

export interface ToolOutput {
  readonly stdout: string;
  readonly stderr: string;
}

const MAX_BUFFER = 64 * 1024 * 1024;

/** Runs a program without a shell. A non-zero exit comes back as an error holding stderr. */
export function runTool(run: ToolRun): Promise<Result<ToolOutput, string>> {
  return new Promise((resolve) => {
    execFile(
      run.bin,
      [...run.args],
      { timeout: run.timeoutMs ?? 120_000, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error !== null) {
          resolve(err(`${run.bin} failed: ${error.message}\n${stderr}`));
          return;
        }
        resolve(ok({ stdout, stderr }));
      },
    );
  });
}

/** True when the program starts and answers `-version`. */
export function hasTool(bin: string): boolean {
  const probe = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  return probe.status === 0;
}
