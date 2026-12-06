/** How much of a child's stderr we keep for error messages. */
export const STDERR_TAIL_BYTES = 64 * 1024;

const LINE_END = /\r\n|\r|\n/;

export interface StderrCollectorOptions {
  /** Called once per non-empty line. `\r` counts as a line end (ffmpeg progress uses it). */
  readonly onLine?: (line: string) => void;
  readonly limitBytes?: number;
}

export interface StderrCollector {
  push(chunk: Uint8Array): void;
  /** Flushes the last unterminated line. */
  finish(): void;
  /** The last `limitBytes` bytes of everything pushed, decoded as UTF-8. */
  tail(): string;
}

function keepLast(current: Uint8Array, chunk: Uint8Array, limit: number): Uint8Array<ArrayBuffer> {
  if (chunk.length >= limit) return chunk.slice(chunk.length - limit);
  const keepFromCurrent = Math.min(current.length, limit - chunk.length);
  const next = new Uint8Array(keepFromCurrent + chunk.length);
  next.set(current.subarray(current.length - keepFromCurrent), 0);
  next.set(chunk, keepFromCurrent);
  return next;
}

/** Turns raw stderr bytes into lines for a progress callback and a bounded tail for errors. */
export function createStderrCollector(options: StderrCollectorOptions): StderrCollector {
  const limit = options.limitBytes ?? STDERR_TAIL_BYTES;
  const decoder = new TextDecoder();
  let tailBytes: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  let pending = '';

  const emit = (line: string): void => {
    if (line !== '') options.onLine?.(line);
  };

  return {
    push(chunk) {
      tailBytes = keepLast(tailBytes, chunk, limit);
      if (options.onLine === undefined) return;
      const parts = (pending + decoder.decode(chunk, { stream: true })).split(LINE_END);
      pending = parts.pop() ?? '';
      parts.forEach(emit);
    },
    finish() {
      if (options.onLine === undefined) return;
      emit(pending + decoder.decode());
      pending = '';
    },
    tail: () => new TextDecoder().decode(tailBytes),
  };
}
