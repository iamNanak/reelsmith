// Low-level SourceBuffer steps shared by the draft feed: one update awaited to its end, a
// remove that never asks for an empty range, and a queue that runs one step at a time.

export interface BufferLike extends EventTarget {
  updating: boolean;
  mode: AppendMode;
  timestampOffset: number;
  appendWindowStart: number;
  appendWindowEnd: number;
  readonly buffered: TimeRanges;
  appendBuffer(data: ArrayBuffer): void;
  remove(start: number, end: number): void;
}

/** Runs `op` on the buffer and resolves on its `updateend` (rejects on `error`). */
export function update(buffer: BufferLike, op: () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const done = (): void => {
      buffer.removeEventListener('updateend', done);
      buffer.removeEventListener('error', failed);
      resolve();
    };
    const failed = (): void => {
      buffer.removeEventListener('updateend', done);
      buffer.removeEventListener('error', failed);
      reject(new Error('SourceBuffer update failed'));
    };
    buffer.addEventListener('updateend', done);
    buffer.addEventListener('error', failed);
    try {
      op();
    } catch (error) {
      buffer.removeEventListener('updateend', done);
      buffer.removeEventListener('error', failed);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** A zero-length (or reversed) remove throws a TypeError in real browsers: skip it. */
export function removeIn(buffer: BufferLike, range: { start: number; end: number }): Promise<void> {
  const start = Math.max(0, range.start);
  if (!(range.end > start)) return Promise.resolve();
  return update(buffer, () => {
    buffer.remove(start, range.end);
  });
}

export function lastBufferedEnd(buffer: BufferLike): number {
  const { buffered } = buffer;
  return buffered.length === 0 ? 0 : buffered.end(buffered.length - 1);
}

/** True when one buffered range holds `sec` (a frame of slack at the range start). */
export function covers(buffer: BufferLike, sec: number): boolean {
  const { buffered } = buffer;
  for (let i = 0; i < buffered.length; i += 1) {
    if (sec >= buffered.start(i) - 0.05 && sec < buffered.end(i)) return true;
  }
  return false;
}

/** True when one buffered range holds all of [start, end]. */
export function spans(buffer: BufferLike, range: { start: number; end: number }): boolean {
  const { buffered } = buffer;
  for (let i = 0; i < buffered.length; i += 1) {
    if (buffered.start(i) <= range.start && buffered.end(i) >= range.end) return true;
  }
  return false;
}

/** One operation at a time, in call order; a failed one does not block the next. */
export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(op: () => Promise<T>): Promise<T> => {
    const run = tail.then(op, op);
    tail = run.catch(() => undefined);
    return run;
  };
}
