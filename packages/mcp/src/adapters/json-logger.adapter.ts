import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LogFields, Logger } from '../ports/logger.port.js';

export interface JsonLoggerOptions {
  /** Where lines go besides the file; process.stderr in production. Never stdout. */
  readonly stream: { write(line: string): unknown };
  /** Optional log file, e.g. `<home>/.work/logs/mcp.log`. */
  readonly filePath?: string;
  readonly now?: () => Date;
}

/** One JSON object per line: {"t","level","msg",...fields}. */
export function createJsonLogger(options: JsonLoggerOptions): Logger {
  const now = options.now ?? (() => new Date());
  let fileOk = options.filePath !== undefined && ensureDir(options.filePath);
  const write = (level: string, msg: string, fields?: LogFields): void => {
    const line = `${safeJson({ t: now().toISOString(), level, msg, ...fields })}\n`;
    options.stream.write(line);
    if (fileOk && options.filePath !== undefined) {
      try {
        appendFileSync(options.filePath, line);
      } catch {
        fileOk = false; // a broken log file must never break the server
      }
    }
  };
  return {
    info: (msg, fields) => {
      write('info', msg, fields);
    },
    warn: (msg, fields) => {
      write('warn', msg, fields);
    },
    error: (msg, fields) => {
      write('error', msg, fields);
    },
  };
}

function ensureDir(filePath: string): boolean {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ msg: 'unserialisable log line' });
  }
}
