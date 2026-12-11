// Sets up the MediaSource the draft preview plays from: an object URL for the <video>, and on
// `sourceopen` one audio and one video SourceBuffer wrapped in an MseFeed. Prefers Safari's
// ManagedMediaSource (the only one on iPhone); DOM only, no logic worth a unit test.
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
  /** Where the playhead is, for evicting far video when the browser's buffer fills. */
  readonly clock?: FeedClock;
}

/** Resolves once neither buffer is mid-update (duration cannot change while one is). */
async function idle(buffers: readonly SourceBuffer[]): Promise<void> {
  let busy = buffers.find((b) => b.updating);
  while (busy !== undefined) {
    await nextUpdateEnd(busy);
    busy = buffers.find((b) => b.updating);
  }
}

function nextUpdateEnd(buffer: SourceBuffer): Promise<void> {
  return new Promise<void>((resolve) => {
    buffer.addEventListener(
      'updateend',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

function openDraft(source: MediaSource, req: DraftMediaRequest): OpenedDraft {
  const audio = source.addSourceBuffer(req.audioMime);
  const video = source.addSourceBuffer(req.videoMime);
  source.duration = req.durationSec;
  const clock: FeedClock = req.clock ?? {
    playheadSec: () => 0,
    durationSec: () => source.duration,
  };
  return {
    feed: createMseFeed({ audio, video }, clock),
    setDurationSec: async (sec) => {
      await idle([audio, video]);
      if (source.readyState === 'open') source.duration = sec;
    },
  };
}

function whenOpen(source: MediaSource, req: DraftMediaRequest): Promise<OpenedDraft> {
  return new Promise((resolve, reject) => {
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
}

/** undefined when the browser has no MSE or cannot play these MIME types. */
export function createDraftMedia(req: DraftMediaRequest): DraftMedia | undefined {
  const Source = mediaSourceClass();
  if (Source === undefined) return undefined;
  if (!Source.isTypeSupported(req.videoMime) || !Source.isTypeSupported(req.audioMime))
    return undefined;
  const source = new Source();
  const url = URL.createObjectURL(source);
  const opened = whenOpen(source, req);
  // Callers that never await `opened` should not see an unhandled rejection.
  opened.catch(() => undefined);
  return {
    url,
    opened,
    close: () => {
      URL.revokeObjectURL(url);
    },
  };
}
