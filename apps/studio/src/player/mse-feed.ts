// Feeds draft bytes into the two SourceBuffers of a MediaSource: one fragmented AAC audio master
// and ~6 s fragmented MP4 video windows, each placed at its start on the output timeline.
// A SourceBuffer takes one append or remove at a time, so each buffer gets its own promise
// chain. When the browser's buffer is full (QuotaExceededError) we drop video far from the
// playhead and retry the append once. The browser may also drop audio on its own (memory
// pressure), so the last audio master is kept and appended again when it no longer covers
// the playhead.
import {
  covers,
  lastBufferedEnd,
  removeIn,
  serial,
  spans,
  update,
  type BufferLike,
} from './mse-ops.js';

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
  /**
   * True when the VIDEO buffer alone holds all of [startSec, endSec] (the element's buffered is
   * audio ∩ video, so it cannot tell a dropped window from missing audio).
   */
  videoSpans(startSec: number, endSec: number): boolean;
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

/**
 * Shifts the master back by its priming and keeps only [0, duration): a master longer than a
 * reel that got shorter must not grow MediaSource.duration back. The buffer is idle here.
 */
function appendMaster(audio: BufferLike, req: { master: AudioMaster; durationSec: number }) {
  const priming = audioPrimingSec({ audioPrimingSec: req.master.primingSec });
  audio.timestampOffset = priming === 0 ? 0 : -priming;
  // Start must stay below end: open the end first, then set start, then close the end.
  audio.appendWindowEnd = Number.POSITIVE_INFINITY;
  audio.appendWindowStart = 0;
  const finite = Number.isFinite(req.durationSec) && req.durationSec > 0;
  if (finite) audio.appendWindowEnd = req.durationSec;
  return update(audio, () => {
    audio.appendBuffer(req.master.bytes);
  });
}

type Queue = ReturnType<typeof serial>;

/** The kept master and where its audio ends once appended. */
interface Kept {
  readonly master: AudioMaster;
  endSec: number;
}

function audioPart(audio: BufferLike, req: { queue: Queue; durationSec: () => number }) {
  const { queue, durationSec } = req;
  let kept: Kept | undefined;
  const append = async (next: Kept) => {
    await appendMaster(audio, { master: next.master, durationSec: durationSec() });
    next.endSec = Math.max(next.endSec, lastBufferedEnd(audio));
  };
  // Nothing to refill at or past the end of the reel or of the master itself.
  const past = (sec: number, k: Kept) => sec >= durationSec() || sec >= k.endSec;
  return {
    appendAudio: (master: AudioMaster) =>
      queue(() => {
        kept = { master, endSec: 0 };
        return append(kept);
      }),
    clearAudio: () =>
      queue(() => {
        kept = undefined;
        return removeIn(audio, { start: 0, end: lastBufferedEnd(audio) });
      }),
    audioCovers: (sec: number) => covers(audio, sec),
    ensureAudio: (sec: number) =>
      queue(async () => {
        if (kept === undefined || covers(audio, sec) || past(sec, kept)) return false;
        await append(kept);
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
    videoSpans: (startSec: number, endSec: number) =>
      spans(video, { start: startSec, end: endSec }),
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
  audio.mode = 'segments';
  const audioQueue = serial();
  const videoQueue = serial();
  // The duration this feed last set; until then, the clock's.
  let known: number | undefined;
  const durationSec = () => known ?? clock.durationSec();
  return {
    ...audioPart(audio, { queue: audioQueue, durationSec }),
    ...videoPart(video, { queue: videoQueue, clock }),
    // Holds the video queue, then the audio queue: both idle while it runs.
    setDuration: (sec, apply) =>
      videoQueue(() =>
        audioQueue(async () => {
          await removeIn(video, { start: sec, end: lastBufferedEnd(video) });
          await removeIn(audio, { start: sec, end: lastBufferedEnd(audio) });
          known = sec;
          apply(sec);
        }),
      ),
  };
}
