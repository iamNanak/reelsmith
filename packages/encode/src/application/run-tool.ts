import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import type { ProcessOutput, ProcessRunner, RunOptions } from '../ports/process-runner.port.js';

/** What encode's use cases need from the outside world to run ffmpeg/ffprobe. */
export interface ToolDeps {
  readonly runner: ProcessRunner;
  /** Absolute paths, resolved by the composition root (platform's findBinary). */
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

export interface ToolRun {
  readonly tool: 'ffmpeg' | 'ffprobe';
  readonly args: readonly string[];
  readonly options?: RunOptions;
}

/** Runs ffmpeg or ffprobe; any failure comes back as a classified EngineError. */
export async function runTool(
  deps: ToolDeps,
  run: ToolRun,
): Promise<Result<ProcessOutput, EngineError>> {
  const file = run.tool === 'ffmpeg' ? deps.ffmpegPath : deps.ffprobePath;
  const result = await deps.runner.run({ file, args: run.args }, run.options);
  return result.ok ? ok(result.value) : err(classifyFfmpegFailure(result.error));
}

export function stdoutText(output: ProcessOutput): string {
  return new TextDecoder().decode(output.stdout);
}
