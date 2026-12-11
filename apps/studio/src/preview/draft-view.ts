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

const AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';
/** A window's first frame may sit a frame late (firstFrame / fps), its last end a frame early. */
const SLACK_SEC = 0.1;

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

export class DraftView {
  private live: Live | undefined;
  /** window → draftKey of what its range holds, once appended. */
  private readonly fed = new Map<number, string>();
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
    if (this.fed.get(window) !== key) return false;
    if (this.buffered(window)) return true;
    this.fed.delete(window);
    return false;
  }

  /** A new master replaces the old one in the open media, and goes into any later one. */
  setAudio(audio: DraftedAudio): void {
    this.audio = audio;
    void this.withFeed(async (o) => {
      await o.feed.appendAudio({ bytes: audio.bytes, primingSec: audio.primingSec });
    });
  }

  /**
   * Appends a window, first creating (and showing) the MediaSource when there is none or the
   * shape changed. 'no-mse': this browser cannot play the draft at all; 'gone': the media was
   * closed or replaced meanwhile (its errors, like "Draft media closed", mean nothing now).
   */
  async append(w: DraftedWindow, shape: DraftShape): Promise<'ok' | 'no-mse' | 'gone'> {
    const live = this.ensureLive(w.mime, shape);
    if (live === undefined) return 'no-mse';
    try {
      const opened = await live.media.opened;
      await opened.feed.appendWindow({ startSec: w.startSec, bytes: w.bytes });
    } catch (error) {
      if (this.live !== live) return 'gone';
      throw error;
    }
    if (this.live !== live) return 'gone';
    this.fed.set(w.window, w.key);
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
  }

  /** The reel got longer or shorter: MediaSource.duration follows, dropping what lies past it. */
  setDuration(sec: number): void {
    if (sec === this.durationSec) return;
    this.durationSec = sec;
    for (const w of [...this.fed.keys()]) if (windowStart(w) >= sec) this.fed.delete(w);
    void this.withFeed((o) => o.setDurationSec(sec));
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
  }

  /** One range of the VIDEO SourceBuffer spans the window (a little slack at both ends). */
  private buffered(window: number): boolean {
    const start = windowStart(window) + SLACK_SEC;
    const end = Math.min(windowStart(window + 1), this.durationSec) - SLACK_SEC;
    return this.live?.feed?.videoSpans(start, end) ?? false;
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
