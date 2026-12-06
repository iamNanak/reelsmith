/**
 * An expected engine failure (missing tool, corrupt clip, disk full), written so an AI agent
 * or a person can act on it. Every package returns these inside a Result.
 */
export interface EngineError {
  /** Stable machine code, e.g. TOOL_MISSING, INPUT_CORRUPT, DISK_FULL. */
  readonly code: string;
  readonly message: string;
  /** What to do about it, e.g. "brew install ffmpeg". */
  readonly hint?: string;
}

export function engineError(code: string, message: string, hint?: string): EngineError {
  return hint === undefined ? { code, message } : { code, message, hint };
}
