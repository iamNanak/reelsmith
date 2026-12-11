// Keeps the Draft preview in step with the edit: after each edit (DEBOUNCE_MS of quiet) it asks
// for the windows around the playhead, plays them as they come, pauses the video when it runs
// dry and resumes it when the missing window lands, and stops drafting while a render runs or
// the tab is hidden. The state it reports (store.draft) drives the badge and player-sync.
import { api } from '../api.js';
import { createDraftMedia } from '../player/draft-media.js';
import type { Player } from '../player/player.js';
import { sourceToOutput } from '../player/time-map.js';
import { draftFallsBack } from '../player-sync.js';
import { follow, type Store, type StudioState } from '../store.js';
import {
  currentOf,
  documentPage,
  firstError,
  type Current,
  type PageVisibility,
} from './draft-context.js';
import { wantedWindows, windowOf } from './draft-grid.js';
import {
  createDraftPipeline,
  DEBOUNCE_MS,
  fetchBytes,
  windowKey,
  type DraftedWindow,
  type DraftPipeline,
  type PipelineAsk,
  type PipelineDeps,
} from './draft-pipeline.js';
import { DraftView, type ViewDeps } from './draft-view.js';

export type { PageVisibility } from './draft-context.js';
import { nextPreview, type PreviewEvent, type PreviewState } from './preview-state.js';

export interface ControllerOptions {
  readonly draft?: PipelineDeps['draft'];
  readonly bytes?: PipelineDeps['bytes'];
  readonly createMedia?: ViewDeps['createMedia'];
  readonly page?: PageVisibility;
}

const LIVE: readonly PreviewState['status'][] = ['stale', 'drafting', 'ready', 'starved'];
const same = (a: PreviewState, b: PreviewState) => JSON.stringify(a) === JSON.stringify(b);

class DraftController {
  private readonly pipeline: DraftPipeline;
  private readonly view: DraftView;
  private readonly page: PageVisibility;
  private readonly offs: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private memo: { key: readonly unknown[]; at: Current | undefined } | undefined;
  private unavailable = false;
  private resumeOnReady = false;
  private stopped = false;
  /** The playhead window and the plan identity of the last ask. */
  private focus: number | undefined;
  private base = '';

  constructor(
    private readonly store: Store,
    private readonly player: Player,
    options: ControllerOptions,
  ) {
    this.view = new DraftView({ player, createMedia: options.createMedia ?? createDraftMedia });
    this.page = options.page ?? documentPage();
    this.pipeline = createDraftPipeline({
      draft: options.draft ?? api.draft,
      bytes: options.bytes ?? fetchBytes,
      onWindow: (w) => void this.onWindow(w),
      onAudio: (a) => {
        this.view.setAudio(a);
      },
      onFailed: (error) => {
        this.dispatch({ type: 'failed', error });
      },
      onUnavailable: () => {
        this.markUnavailable();
      },
    });
  }

  start(): void {
    const follows: [(s: StudioState) => readonly unknown[], () => void][] = [
      [(s) => [s.previewMode, s.planId === undefined], this.onMode.bind(this)],
      [
        (s) => [s.planId, s.plan, s.issues, s.renderOptions, s.previewCanvas, s.analysis],
        this.onEdit.bind(this),
      ],
      [(s) => [s.render.status === 'running'], this.onRender.bind(this)],
      [(s) => [s.previewMode === 'draft' && !draftFallsBack(s)], this.onShown.bind(this)],
    ];
    for (const [pick, run] of follows) this.offs.push(follow(this.store, pick, run));
    this.offs.push(this.page.onChange(this.onVisible.bind(this)));
    this.player.onSeeking(this.onSeeking.bind(this));
    this.player.onWaiting(this.onWaiting.bind(this));
    this.player.onTime(this.onTime.bind(this));
    this.onMode(); // a Studio opened with a plan leaves 'off' at once
  }

  stop(): void {
    this.stopped = true;
    this.halt();
    for (const off of this.offs) off();
    this.view.close();
  }

  private dispatch(event: PreviewEvent): void {
    const now = this.store.get().draft;
    const next = nextPreview(now, event);
    if (!same(now, next)) this.store.set({ draft: next });
  }

  private onMode(): void {
    const s = this.store.get();
    if (s.previewMode !== 'draft') {
      this.halt();
      this.dispatch({ type: 'mode', mode: s.previewMode });
      return;
    }
    if (s.planId === undefined) return;
    if (s.draft.status === 'off') this.dispatch({ type: 'mode', mode: 'draft' });
    this.applyHolds();
    this.ask();
  }

  /** Re-states what keeps the draft from running: a mode switch to Draft starts from 'stale'. */
  private applyHolds(): void {
    if (this.unavailable) {
      this.dispatch({ type: 'unavailable' });
      return;
    }
    const error = firstError(this.store.get());
    this.dispatch(error === undefined ? { type: 'plan' } : { type: 'plan', firstError: error });
    if (this.store.get().render.status === 'running')
      this.dispatch({ type: 'render', running: true });
    if (this.page.hidden()) this.dispatch({ type: 'visible', visible: false });
  }

  private onEdit(): void {
    if (this.unavailable || this.stopped) return;
    const error = firstError(this.store.get());
    this.dispatch(error === undefined ? { type: 'plan' } : { type: 'plan', firstError: error });
    this.dispatch({ type: 'edited' });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.ask();
    }, DEBOUNCE_MS);
  }

  private onRender(): void {
    const running = this.store.get().render.status === 'running';
    this.dispatch({ type: 'render', running });
    if (running) this.halt();
    else this.ask();
  }

  private onVisible(): void {
    const visible = !this.page.hidden();
    this.dispatch({ type: 'visible', visible });
    if (visible) this.ask();
    else this.halt();
  }

  /** The player left the draft (Final, Raw, or the clip standing in): its MediaSource is gone. */
  private onShown(): void {
    const s = this.store.get();
    if (s.previewMode === 'draft' && !draftFallsBack(s)) return;
    this.view.close();
    this.resumeOnReady = false;
  }

  /** A seek asks at once (last focus wins), unless an edit's quiet time is still running. */
  private onSeeking(): void {
    if (this.store.get().previewMode !== 'draft') return;
    this.view.ensureAudio(this.player.video.currentTime);
    if (this.timer === undefined) this.ask();
  }

  private onTime(): void {
    const current = this.current();
    if (current === undefined || this.timer !== undefined) return;
    if (this.store.get().previewMode !== 'draft') return;
    if (this.playheadWindow(current) !== this.focus) this.ask();
  }

  /** Stalled while playing: refill the audio; a missing playhead window starves the video. */
  private onWaiting(): void {
    const { video } = this.player;
    if (this.store.get().previewMode !== 'draft' || video.paused || !this.view.open) return;
    this.view.ensureAudio(video.currentTime);
    const current = this.current();
    if (current === undefined) return;
    // The last frame: playback ran out of reel, not of draft.
    if (this.outputMs(current) >= current.ask.durationMs - current.frameMs) return;
    const window = this.playheadWindow(current);
    if (this.view.has(window, windowKey(current.ask, window))) return;
    this.dispatch({ type: 'starved' });
    if (this.store.get().draft.status === 'starved') {
      video.pause();
      this.resumeOnReady = true;
    }
    this.ask();
  }

  private canAsk(): boolean {
    const s = this.store.get();
    if (this.stopped || this.unavailable || s.previewMode !== 'draft') return false;
    if (s.render.status === 'running' || this.page.hidden()) return false;
    return LIVE.includes(s.draft.status);
  }

  /** Asks for the playhead's window and the ones ahead that the player does not hold yet. */
  private ask(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const current = this.current();
    if (!this.canAsk() || current === undefined) return;
    const { ask } = current;
    const focus = this.playheadWindow(current);
    this.prepare(ask, focus);
    this.focus = focus;
    const { video } = this.player;
    const windows = wantedWindows({
      playheadMs: Math.min(this.outputMs(current), ask.durationMs - 1),
      durationMs: ask.durationMs,
      playing: !video.paused,
      rate: video.playbackRate > 0 ? video.playbackRate : 1,
    }).filter((w) => !this.view.has(w, windowKey(ask, w)));
    const there = this.view.has(focus, windowKey(ask, focus));
    this.dispatch(there ? { type: 'windowReady', atPlayhead: true } : { type: 'drafting' });
    this.pipeline.ask(ask, windows);
  }

  /** A new plan, canvas or options keeps only the playhead window; the duration follows. */
  private prepare(ask: PipelineAsk, focus: number): void {
    const base = windowKey(ask, 0);
    if (base !== this.base && this.base !== '') this.view.keepOnly(focus);
    this.base = base;
    this.view.setDuration(ask.durationMs / 1000);
  }

  private async onWindow(w: DraftedWindow): Promise<void> {
    const current = this.current();
    if (!this.canAsk() || current === undefined) return;
    const shape = { aspect: current.ask.canvas, segments: current.segments };
    try {
      if (!(await this.view.append(w, shape))) {
        this.markUnavailable();
        return;
      }
    } catch (error) {
      this.dispatch({
        type: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const atPlayhead = w.window === this.playheadWindow(current);
    this.dispatch({ type: 'windowReady', atPlayhead });
    if (atPlayhead && this.resumeOnReady) {
      this.resumeOnReady = false;
      void this.player.video.play().catch(() => undefined);
    }
  }

  private markUnavailable(): void {
    this.unavailable = true;
    this.halt();
    this.view.close();
    this.dispatch({ type: 'unavailable' });
  }

  private halt(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pipeline.stop();
  }

  /** The current ask, worked out again only when the plan, analysis or options change. */
  private current(): Current | undefined {
    const s = this.store.get();
    const key = [s.plan, s.analysis, s.planId, s.previewCanvas, s.renderOptions];
    const memo = this.memo;
    if (memo === undefined || key.some((value, i) => value !== memo.key[i])) {
      this.memo = { key, at: currentOf(s) };
    }
    return this.memo?.at;
  }

  /** The playhead on the reel's (output) clock, whatever the player shows now. */
  private outputMs(current: Current): number {
    return sourceToOutput(current.segments, this.player.sourceMs());
  }

  private playheadWindow(current: Current): number {
    return windowOf(Math.min(this.outputMs(current), current.ask.durationMs - 1));
  }
}

export function startDraftController(req: {
  store: Store;
  player: Player;
  options?: ControllerOptions;
}): { stop(): void } {
  const controller = new DraftController(req.store, req.player, req.options ?? {});
  controller.start();
  return {
    stop: () => {
      controller.stop();
    },
  };
}
