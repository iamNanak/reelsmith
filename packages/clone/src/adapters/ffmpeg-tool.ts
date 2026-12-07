// Shared plumbing for the FFmpeg adapters: run a tool on one local file, map failures to
// EngineError codes an agent can act on.
import { stat } from 'node:fs/promises';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ProcessError, ProcessRunner } from '@reelsmith/platform';

export interface FfmpegDeps {
  readonly runner: ProcessRunner;
  /** Absolute paths from findBinary; plain names fall back to PATH. */
  readonly ffmpeg?: string;
  readonly ffprobe?: string;
}

export interface ToolRun {
  readonly tool: string;
  readonly args: readonly string[];
  /** The local file the tool reads; checked before the tool runs. */
  readonly input: string;
  /** Said when the tool exits with an error, e.g. "ffmpeg could not decode the video." */
  readonly failure: string;
  readonly signal?: AbortSignal | undefined;
}

const FFMPEG_INSTALL = 'brew install ffmpeg';

function lastLine(text: string): string {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  return lines.at(-1)?.trim() ?? '';
}

function toolError(error: ProcessError, run: ToolRun): EngineError {
  if (error.kind === 'aborted') return engineError('ABORTED', 'Learning the style was cancelled.');
  if (error.kind === 'not-found' || error.kind === 'not-executable') {
    const name = run.tool.split('/').at(-1) ?? run.tool;
    return engineError('TOOL_MISSING', `${name} was not found.`, `Install it: ${FFMPEG_INSTALL}`);
  }
  const detail = lastLine(error.stderrTail);
  return engineError('INPUT_CORRUPT', detail === '' ? run.failure : `${run.failure} ${detail}`);
}

async function isFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => undefined);
  return info?.isFile() === true;
}

/** Runs the tool (argument array, no shell) and returns its stdout bytes. */
export async function runTool(
  runner: ProcessRunner,
  run: ToolRun,
): Promise<Result<Uint8Array, EngineError>> {
  if (!(await isFile(run.input))) {
    return err(
      engineError('CLIP_NOT_FOUND', `No file at ${run.input}.`, 'Check the path and try again.'),
    );
  }
  const command = { file: run.tool, args: run.args };
  const result = await runner.run(command, run.signal ? { signal: run.signal } : {});
  return result.ok ? ok(result.value.stdout) : err(toolError(result.error, run));
}

/** Arguments every ffmpeg read starts with: quiet, no prompts, no stdin. */
export function ffmpegInput(path: string): string[] {
  return ['-nostdin', '-hide_banner', '-v', 'error', '-i', path];
}
