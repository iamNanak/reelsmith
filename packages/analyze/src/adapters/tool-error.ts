import { stat } from 'node:fs/promises';
import { engineError, type EngineError } from '@reelsmith/schema';
import type { ProcessError } from '../ports/process.port.js';

export interface ToolContext {
  /** Binary name shown to the user, e.g. "ffmpeg". */
  readonly tool: string;
  /** How to install it, e.g. "brew install ffmpeg". */
  readonly install: string;
  /** Code for a non-zero exit, e.g. INPUT_CORRUPT. */
  readonly exitCode: string;
  readonly exitMessage: string;
}

function lastLine(text: string): string {
  return (
    text
      .trim()
      .split('\n')
      .filter((line) => line.trim() !== '')
      .at(-1) ?? ''
  );
}

/** Turns a failed process into an EngineError an agent can act on. */
export function toolError(error: ProcessError, ctx: ToolContext): EngineError {
  if (error.kind === 'aborted') {
    return engineError('ABORTED', 'Analysis was cancelled.');
  }
  if (error.kind === 'not-found' || error.kind === 'not-executable') {
    return engineError('TOOL_MISSING', `${ctx.tool} was not found.`, `Install it: ${ctx.install}`);
  }
  const detail = lastLine(error.stderrTail);
  return engineError(
    ctx.exitCode,
    detail === '' ? ctx.exitMessage : `${ctx.exitMessage} ${detail}`,
  );
}

export async function isFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => undefined);
  return info?.isFile() === true;
}

export const FFMPEG_INSTALL = 'brew install ffmpeg';
export const WHISPER_INSTALL = 'brew install whisper-cpp';
