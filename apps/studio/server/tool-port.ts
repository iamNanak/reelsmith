// The one thing the bridge needs from the MCP server: call a tool, get its answer.

export interface ToolImage {
  readonly data: string;
  readonly mimeType: string;
  /** The text part just before the image (B-roll tools name the candidate there). */
  readonly label?: string;
}

export interface ToolOutcome {
  readonly text: string;
  readonly structured: Record<string, unknown>;
  readonly isError: boolean;
  readonly images: readonly ToolImage[];
}

export interface ToolCaller {
  /** Aborting the signal cancels the call on the server (MCP notifications/cancelled). */
  call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolOutcome>;
}

/** The JSON the HTTP API returns for a tool answer. */
export function outcomeBody(outcome: ToolOutcome): Record<string, unknown> {
  return { ok: !outcome.isError, text: outcome.text, ...outcome.structured };
}

export const TERMINAL_STATES: readonly string[] = ['succeeded', 'failed', 'cancelled'];

export function isTerminalState(state: unknown): boolean {
  return typeof state === 'string' && TERMINAL_STATES.includes(state);
}
