/** Structured log fields; values must be JSON-serialisable. */
export type LogFields = Readonly<Record<string, unknown>>;

/**
 * Diagnostic log. Never stdout: on a stdio MCP server stdout carries the protocol, so one
 * stray line breaks the connection. Adapters write JSON lines to stderr and a log file.
 */
export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}
