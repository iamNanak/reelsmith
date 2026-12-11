// Feeds draft bytes into the two SourceBuffers of a MediaSource: one fragmented AAC audio master
// and ~6 s fragmented MP4 video windows, each placed at its start on the output timeline.
// A SourceBuffer takes one append or remove at a time, so each buffer gets its own promise
// chain. When the browser's buffer is full (QuotaExceededError) we drop video far from the
// playhead and retry the append once. The browser may also drop audio on its own (memory
// pressure), so the last audio master is kept and appended again when it no longer covers
// the playhead.
import { covers, lastBufferedEnd, removeIn, serial, update, type BufferLike } from './mse-ops.js';

export type { BufferLike } from './mse-ops.js';

export interface AudioMaster {
  readonly bytes: ArrayBuffer;
  /** Encoder priming at the file's start (AAC: 1024 or 2112 samples); trimmed off. */
  readonly primingSec?: number;
}

export interface MseFeed {
  appendAudio(master: AudioMaster): Promise<void>;
  /** Removes all audio and forgets the kept master. */
  clearAudio(): Promise<void>;
  /** True when buffered audio holds `sec`. */
  audioCovers(sec: number): boolean;
  /** Appends the kept master again when audio no longer holds `sec`; true when it did. */
  ensureAudio(sec: number): Promise<boolean>;
  appendWindow(w: { startSec: number; bytes: ArrayBuffer }): Promise<void>;
  removeRange(startSec: number, endSec: number): Promise<void>;
  /** Keeps −30 s … +60 s of video around the playhead; drops the rest. */
  evictAround(playheadSec: number, durationSec: number): Promise<void>;
  /**
   * Runs `apply(sec)` (setting MediaSource.duration) with both buffers idle, after removing
   * everything buffered past `sec`: a duration below a buffered timestamp throws.
   */
  setDuration(sec: number, apply: (sec: number) => void): Promise<void>;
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

/** The reply's `audioPrimingSec` (render_draft, Task 13), 0 when absent or nonsense. */
export function audioPrimingSec(reply: { readonly audioPrimingSec?: number | undefined }) {
  const sec = reply.audioPrimingSec ?? 0;
  return Number.isFinite(sec) && sec > 0 ? sec : 0;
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

/** Shifts the master back by its priming and cuts what falls before 0, then appends it. */
function appendMaster(audio: BufferLike, master: AudioMaster): Promise<void> {
  const priming = audioPrimingSec({ audioPrimingSec: master.primingSec });
  audio.timestampOffset = priming === 0 ? 0 : -priming;
  audio.appendWindowStart = 0;
  return update(audio, () => {
    audio.appendBuffer(master.bytes);
  });
}

type Queue = ReturnType<typeof serial>;

function audioPart(audio: BufferLike, queue: Queue) {
  let kept: AudioMaster | undefined;
  return {
    appendAudio: (master: AudioMaster) =>
      queue(() => {
        kept = master;
        return appendMaster(audio, master);
      }),
    clearAudio: () =>
      queue(() => {
        kept = undefined;
        return removeIn(audio, { start: 0, end: lastBufferedEnd(audio) });
      }),
    audioCovers: (sec: number) => covers(audio, sec),
    ensureAudio: (sec: number) =>
      queue(async () => {
        if (kept === undefined || covers(audio, sec)) return false;
        await appendMaster(audio, kept);
        return true;
      }),
  };
}

function videoPart(video: BufferLike, req: { queue: Queue; clock: FeedClock }) {
  const { queue, clock } = req;
  return {
    appendWindow: (w: { startSec: number; bytes: ArrayBuffer }) =>
      queue(() => {
        video.timestampOffset = w.startSec;
        return appendWithRetry(video, w.bytes, clock);
      }),
    removeRange: (startSec: number, endSec: number) =>
      queue(() => removeIn(video, { start: startSec, end: endSec })),
    // Only video is evicted: audio is one small master, kept whole.
    evictAround: (playheadSec: number, durationSec: number) =>
      queue(() => evict(video, { playheadSec, durationSec })),
  };
}

export function createMseFeed(
  buffers: { audio: BufferLike; video: BufferLike },
  clock: FeedClock,
): MseFeed {
  const { audio, video } = buffers;
  // Each window's own timestamps start at 0; segments mode + timestampOffset places it.
  video.mode = 'segments';
  const audioQueue = serial();
  const videoQueue = serial();
  return {
    ...audioPart(audio, audioQueue),
    ...videoPart(video, { queue: videoQueue, clock }),
    // Holds the video queue, then the audio queue: both idle while it runs.
    setDuration: (sec, apply) =>
      videoQueue(() =>
        audioQueue(async () => {
          await removeIn(video, { start: sec, end: lastBufferedEnd(video) });
          await removeIn(audio, { start: sec, end: lastBufferedEnd(audio) });
          apply(sec);
        }),
      ),
  };
}
