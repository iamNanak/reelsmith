// The MediaSource side of the draft preview: one DraftMedia per picture shape (canvas, codecs,
// cuts), the audio master, which window holds which draft, and the reel's duration. The draft
// controller decides WHEN; this module only knows HOW to put drafted bytes in front of the player.
import type { TimelineSegment } from '@reelsmith/schema';
import type { DraftMedia, DraftMediaRequest, OpenedDraft } from '../player/draft-media.js';
import type { MseFeed } from '../player/mse-feed.js';
import type { Player } from '../player/player.js';
import { swapSource } from '../player/swap-source.js';
import type { DraftedAudio, DraftedWindow } from './draft-pipeline.js';
import { WINDOW_MS } from './draft-grid.js';
import { windowSlackSec } from './draft-placement.js';
import { draftTiming } from './draft-timing.js';

const AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';

export interface ViewDeps {
  readonly player: Player;
  createMedia(req: DraftMediaRequest): DraftMedia | undefined;
}

/** How the drafted picture is laid out: a change needs a new MediaSource. */
export interface DraftShape {
  readonly aspect: string;
  readonly segments: readonly TimelineSegment[];
}

interface Live {
  readonly media: DraftMedia;
  readonly key: string;
  /** Set once the media opened (always before any window is appended to it). */
  feed?: MseFeed;
}

const windowStart = (window: number) => (window * WINDOW_MS) / 1000;

/** What one window's range holds once appended: the draft's key, and its file's frame rate. */
interface Fed {
  readonly key: string;
  readonly fps: number;
}

/**
 * 'no-mse': this browser cannot play drafts; 'gone': the media was closed or replaced meanwhile;
 * 'busy': this window is being appended already; 'misplaced': appended, but the video buffer
 * does not hold the window where it belongs (never counted as had, so never asked in a loop).
 */
export type AppendResult = 'ok' | 'no-mse' | 'gone' | 'busy' | 'misplaced';

export class DraftView {
  private live: Live | undefined;
  /** window → what its range holds, once appended. */
  private readonly fed = new Map<number, Fed>();
  /** Keys being appended now: a second delivery of the same window waits for the first. */
  private readonly appending = new Set<string>();
  private audio: DraftedAudio | undefined;
  private durationSec = 0;

  constructor(private readonly deps: ViewDeps) {}

  /** True while a draft MediaSource is the player's source. */
  get open(): boolean {
    return this.live !== undefined;
  }

  /**
   * True when `window` holds the draft with this key AND the video still has it buffered: the
   * browser may evict video (quota, or ManagedMediaSource under memory pressure) on its own.
   */
  has(window: number, key: string): boolean {
    const fed = this.fed.get(window);
    if (fed?.key !== key) return false;
    if (this.buffered(window, fed.fps)) return true;
    this.fed.delete(window);
    return false;
  }

  /** True while this window's bytes are being appended. */
  busy(key: string): boolean {
    return this.appending.has(key);
  }

  /** A new master replaces the old one in the open media, and goes into any later one. */
  setAudio(audio: DraftedAudio): void {
    this.audio = audio;
    void this.withFeed(async (o) => {
      await o.feed.appendAudio({ bytes: audio.bytes, primingSec: audio.primingSec });
    });
    this.endIfComplete();
  }

  /**
   * Appends a window, first creating (and showing) the MediaSource when there is none or the
   * shape changed, then checks the video buffer holds it where it belongs.
   */
  async append(w: DraftedWindow, shape: DraftShape): Promise<AppendResult> {
    if (this.appending.has(w.key)) return 'busy';
    const live = this.ensureLive(w.mime, shape);
    if (live === undefined) return 'no-mse';
    this.appending.add(w.key);
    try {
      const opened = await live.media.opened;
      await opened.feed.appendWindow({ startSec: w.startSec, bytes: w.bytes });
    } catch (error) {
      if (this.live !== live) return 'gone';
      throw error;
    } finally {
      this.appending.delete(w.key);
    }
    if (this.live !== live) return 'gone';
    if (!this.buffered(w.window, w.fps)) return 'misplaced';
    this.fed.set(w.window, { key: w.key, fps: w.fps });
    draftTiming.step('window appended', { window: w.window });
    this.endIfComplete();
    return 'ok';
  }

  /**
   * A new plan, canvas or options: drops every drafted window except the one at the playhead,
   * whose old picture stays up (frozen) until its new draft replaces it.
   */
  keepOnly(window: number): void {
    for (const w of [...this.fed.keys()]) if (w !== window) this.fed.delete(w);
    const start = windowStart(window);
    const end = windowStart(window + 1);
    // Both removes are queued at once, ahead of any append that follows (a cache hit).
    // remove() throws when it starts past the duration: there is nothing there anyway.
    const ranges: [number, number][] = [];
    if (start > 0) ranges.push([0, start]);
    if (end < this.durationSec) ranges.push([end, Number.POSITIVE_INFINITY]);
    void this.withFeed((o) => Promise.all(ranges.map(([a, b]) => o.feed.removeRange(a, b))));
    this.endIfComplete();
  }

  /** The reel got longer or shorter: MediaSource.duration follows, dropping what lies past it. */
  setDuration(sec: number): void {
    if (sec === this.durationSec) return;
    this.durationSec = sec;
    for (const w of [...this.fed.keys()]) if (windowStart(w) >= sec) this.fed.delete(w);
    void this.withFeed((o) => o.setDurationSec(sec));
    this.endIfComplete();
  }

  /** Re-appends the audio master when the browser dropped the audio under the playhead. */
  ensureAudio(sec: number): void {
    void this.withFeed((o) => o.feed.ensureAudio(sec));
  }

  /** The player moved to another source: this MediaSource is detached, so let it go. */
  close(): void {
    this.live?.media.close();
    this.live = undefined;
    this.fed.clear();
    this.appending.clear();
  }

  /**
   * QA NEW-2: the last window's video ends a frame or two before the reel's duration, so playback
   * waits there and never reaches "ended" until the stream is ended. An append, remove or
   * duration change after this reopens the source (MSE spec), so each of them calls this again.
   * Queued behind the step that called it, on the same open media.
   */
  private endIfComplete(): void {
    if (this.holdsEnd()) void this.withFeed((o) => o.endOfStream());
  }

  /** True when a held window reaches the reel's end (a tail under two frames joins it). */
  private holdsEnd(): boolean {
    for (const [window, fed] of this.fed) {
      const last = windowStart(window + 1) >= this.durationSec - 2 / fed.fps;
      if (last && this.buffered(window, fed.fps)) return true;
    }
    return false;
  }

  /**
   * One range of the VIDEO SourceBuffer spans the window, with slack at both ends: a window may
   * start one draft frame late (the window before covers that) and end a frame early.
   */
  private buffered(window: number, fps: number): boolean {
    const slack = windowSlackSec(fps);
    const start = windowStart(window) + slack;
    const end = Math.min(windowStart(window + 1), this.durationSec) - slack;
    return this.live?.feed?.videoSpans(start, Math.max(start, end)) ?? false;
  }

  private ensureLive(videoMime: string, shape: DraftShape): Live | undefined {
    const audioMime = this.audio?.mime ?? AUDIO_MIME;
    const key = JSON.stringify([shape.aspect, videoMime, audioMime, shape.segments]);
    if (this.live?.key === key) return this.live;
    this.close();
    const { player } = this.deps;
    const media = this.deps.createMedia({
      videoMime,
      audioMime,
      durationSec: this.durationSec,
      clock: { playheadSec: () => player.video.currentTime, durationSec: () => this.durationSec },
    });
    if (media === undefined) return undefined;
    const live: Live = { media, key };
    this.live = live;
    void media.opened.then(
      (opened) => {
        live.feed = opened.feed;
      },
      () => undefined,
    );
    swapSource(player, { url: media.url, aspect: shape.aspect, segments: shape.segments });
    const audio = this.audio;
    if (audio !== undefined) this.setAudio(audio);
    return live;
  }

  /** Runs `op` on the open media; a closed or failed media just skips it. */
  private async withFeed(op: (opened: OpenedDraft) => Promise<unknown>): Promise<void> {
    const live = this.live;
    if (live === undefined) return;
    try {
      await op(await live.media.opened);
    } catch {
      // Closed under us (a newer media or source took over): nothing left to update.
    }
  }
}
