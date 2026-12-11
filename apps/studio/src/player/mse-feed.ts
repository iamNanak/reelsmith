// Feeds draft bytes into the two SourceBuffers of a MediaSource: one fragmented AAC audio master
// and ~6 s fragmented MP4 video windows, each placed at its start on the output timeline.
// A SourceBuffer takes one append or remove at a time, so each buffer gets its own promise
// chain. When the browser's buffer is full (QuotaExceededError) we drop video far from the
// playhead and retry the append once.

export interface BufferLike extends EventTarget {
  updating: boolean;
  mode: AppendMode;
  timestampOffset: number;
  readonly buffered: TimeRanges;
  appendBuffer(data: ArrayBuffer): void;
  remove(start: number, end: number): void;
}

export interface MseFeed {
  appendAudio(bytes: ArrayBuffer): Promise<void>;
  clearAudio(): Promise<void>;
  appendWindow(w: { startSec: number; bytes: ArrayBuffer }): Promise<void>;
  removeRange(startSec: number, endSec: number): Promise<void>;
  /** Keeps −30 s … +60 s of video around the playhead; drops the rest. */
  evictAround(playheadSec: number, durationSec: number): Promise<void>;
}

export interface FeedClock {
  playheadSec(): number;
  durationSec(): number;
}

export const EVICT_BEHIND_SEC = 30;
export const EVICT_AHEAD_SEC = 60;

/**
 * Where a draft window starts on the output timeline: its first output frame over the frame
 * rate (the encoder may round a window's start to the frame grid), else the asked startMs.
 */
export function windowStartSec(reply: {
  readonly firstFrame?: number | undefined;
  readonly fps?: number | undefined;
  readonly startMs?: number | undefined;
}): number {
  const { firstFrame, fps } = reply;
  if (firstFrame !== undefined && fps !== undefined && fps > 0) return firstFrame / fps;
  return (reply.startMs ?? 0) / 1000;
}

/** Runs `op` on the buffer and resolves on its `updateend` (rejects on `error`). */
function update(buffer: BufferLike, op: () => void): Promise<void> {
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
function removeIn(buffer: BufferLike, range: { start: number; end: number }): Promise<void> {
  const start = Math.max(0, range.start);
  if (!(range.end > start)) return Promise.resolve();
  return update(buffer, () => {
    buffer.remove(start, range.end);
  });
}

function lastBufferedEnd(buffer: BufferLike): number {
  const { buffered } = buffer;
  return buffered.length === 0 ? 0 : buffered.end(buffered.length - 1);
}

async function evict(buffer: BufferLike, at: { playheadSec: number; durationSec: number }) {
  const end = Number.isFinite(at.durationSec) ? at.durationSec : lastBufferedEnd(buffer);
  await removeIn(buffer, { start: 0, end: at.playheadSec - EVICT_BEHIND_SEC });
  await removeIn(buffer, { start: at.playheadSec + EVICT_AHEAD_SEC, end });
}

const isQuota = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

async function appendWithRetry(buffer: BufferLike, bytes: ArrayBuffer, clock: FeedClock) {
  const append = () =>
    update(buffer, () => {
      buffer.appendBuffer(bytes);
    });
  try {
    await append();
  } catch (error) {
    if (!isQuota(error)) throw error;
    await evict(buffer, { playheadSec: clock.playheadSec(), durationSec: clock.durationSec() });
    await append();
  }
}

/** One operation at a time, in call order; a failed one does not block the next. */
function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(op: () => Promise<T>): Promise<T> => {
    const run = tail.then(op, op);
    tail = run.catch(() => undefined);
    return run;
  };
}

const NO_CLOCK: FeedClock = { playheadSec: () => 0, durationSec: () => 0 };

export function createMseFeed(
  buffers: { audio: BufferLike; video: BufferLike },
  clock: FeedClock = NO_CLOCK,
): MseFeed {
  const { audio, video } = buffers;
  // Each window's own timestamps start at 0; segments mode + timestampOffset places it.
  video.mode = 'segments';
  const audioQueue = serial();
  const videoQueue = serial();
  return {
    appendAudio: (bytes) =>
      audioQueue(() =>
        update(audio, () => {
          audio.appendBuffer(bytes);
        }),
      ),
    clearAudio: () => audioQueue(() => removeIn(audio, { start: 0, end: lastBufferedEnd(audio) })),
    appendWindow: (w) =>
      videoQueue(() => {
        video.timestampOffset = w.startSec;
        return appendWithRetry(video, w.bytes, clock);
      }),
    removeRange: (startSec, endSec) =>
      videoQueue(() => removeIn(video, { start: startSec, end: endSec })),
    // Only video is evicted: the audio master is appended once and cannot be fetched back.
    evictAround: (playheadSec, durationSec) =>
      videoQueue(() => evict(video, { playheadSec, durationSec })),
  };
}
