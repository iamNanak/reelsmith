// Sets up the MediaSource the draft preview plays from: an object URL for the <video>, and on
// `sourceopen` one audio and one video SourceBuffer wrapped in an MseFeed. Prefers Safari's
// ManagedMediaSource (the only one on iPhone). Tested with a fake MediaSource class.
import { createMseFeed, type FeedClock, type MseFeed } from './mse-feed.js';

type MediaSourceClass = typeof MediaSource;

/** ManagedMediaSource where present, else MediaSource, else undefined (no MSE at all). */
export function mediaSourceClass(): MediaSourceClass | undefined {
  const scope = globalThis as {
    ManagedMediaSource?: MediaSourceClass;
    MediaSource?: MediaSourceClass;
  };
  return scope.ManagedMediaSource ?? scope.MediaSource;
}

export interface OpenedDraft {
  readonly feed: MseFeed;
  setDurationSec(sec: number): Promise<void>;
  /**
   * Says no more data comes, so playback can reach "ended" (the last frame may end a little
   * before the duration). A later append or remove reopens the source, per the MSE spec.
   */
  endOfStream(): Promise<void>;
}

export interface DraftMedia {
  readonly url: string;
  readonly opened: Promise<OpenedDraft>;
  close(): void;
}

export interface DraftMediaRequest {
  readonly videoMime: string;
  readonly audioMime: string;
  readonly durationSec: number;
  /**
   * The real playhead and duration. Required: quota eviction keeps −30 s … +60 s around it,
   * so a wrong playhead would evict the window being played.
   */
  readonly clock: FeedClock;
}

function openDraft(source: MediaSource, req: DraftMediaRequest): OpenedDraft {
  const audio = source.addSourceBuffer(req.audioMime);
  const video = source.addSourceBuffer(req.videoMime);
  source.duration = req.durationSec;
  const feed = createMseFeed({ audio, video }, req.clock);
  // ManagedMediaSource (Safari) may drop buffered audio under memory pressure and says so.
  audio.addEventListener('bufferedchange', () => {
    void feed.ensureAudio(req.clock.playheadSec()).catch(() => undefined);
  });
  return {
    feed,
    setDurationSec: (sec) =>
      feed.setDuration(sec, (next) => {
        // MediaSource.duration throws unless open; after endOfStream it is 'ended'.
        if (source.readyState === 'ended') reopen(video);
        if (source.readyState === 'open') source.duration = next;
      }),
    endOfStream: () =>
      feed.whenIdle(() => {
        if (source.readyState === 'open') source.endOfStream();
      }),
  };
}

/**
 * Setting a SourceBuffer's timestampOffset reopens an 'ended' MediaSource (MSE spec, the
 * timestampOffset setter); the same value changes nothing else. Only called with the buffer idle.
 */
function reopen(buffer: SourceBuffer): void {
  const offset = buffer.timestampOffset;
  buffer.timestampOffset = offset;
}

/** Resolves on `sourceopen`; rejects on `sourceclose` or when `cancel` is called first. */
function whenOpen(source: MediaSource, req: DraftMediaRequest) {
  let cancel: (reason: Error) => void = () => undefined;
  const opened = new Promise<OpenedDraft>((resolve, reject) => {
    cancel = reject;
    source.addEventListener('sourceclose', () => {
      reject(new Error('Draft media closed'));
    });
    source.addEventListener(
      'sourceopen',
      () => {
        try {
          resolve(openDraft(source, req));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
      { once: true },
    );
  });
  return { opened, cancel };
}

/** undefined when the browser has no MSE or cannot play these MIME types. */
export function createDraftMedia(req: DraftMediaRequest): DraftMedia | undefined {
  const Source = mediaSourceClass();
  if (Source === undefined) return undefined;
  if (!Source.isTypeSupported(req.videoMime) || !Source.isTypeSupported(req.audioMime))
    return undefined;
  const source = new Source();
  const url = URL.createObjectURL(source);
  const { opened, cancel } = whenOpen(source, req);
  // Callers that never await `opened` should not see an unhandled rejection.
  opened.catch(() => undefined);
  return {
    url,
    opened,
    close: () => {
      cancel(new Error('Draft media closed'));
      URL.revokeObjectURL(url);
    },
  };
}
