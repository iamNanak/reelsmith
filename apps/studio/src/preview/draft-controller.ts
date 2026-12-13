// Keeps the Draft preview in step with the edit: after each edit (DEBOUNCE_MS of quiet) it asks
// for the windows around the playhead, plays them as they come, pauses the video when it runs
// dry and resumes it when the missing window lands, and stops drafting while a render runs or
// the tab is hidden. The state it reports (store.draft) drives the badge and player-sync.
import { api } from '../api.js';
import { createDraftMedia } from '../player/draft-media.js';
import type { Player } from '../player/player.js';
import { draftFallsBack } from '../player-sync.js';
import { follow, type Store, type StudioState } from '../store.js';
import { on } from '../ui/dom.js';
import {
  CurrentAsk,
  documentPage,
  firstError,
  type Current,
  type PageVisibility,
} from './draft-context.js';
import { wantedWindows } from './draft-grid.js';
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
import { StarveResume } from './draft-resume.js';
import { followRetry } from './draft-retry.js';
import { MISPLACED } from './draft-placement.js';
import { stalledOn, stallFacts } from './draft-stall.js';
import { editDelays } from './draft-timing.js';
import { DraftView, type AppendResult, type ViewDeps } from './draft-view.js';
import { nextPreview, type PreviewEvent, type PreviewState } from './preview-state.js';

export type { PageVisibility } from './draft-context.js';

export interface ControllerOptions {
  readonly draft?: PipelineDeps['draft'];
  readonly bytes?: PipelineDeps['bytes'];
  readonly createMedia?: ViewDeps['createMedia'];
  readonly page?: PageVisibility;
}

const LIVE: readonly PreviewState['status'][] = ['stale', 'drafting', 'ready', 'starved'];
const same = (a: PreviewState, b: PreviewState) => JSON.stringify(a) === JSON.stringify(b);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

class DraftController {
  private readonly pipeline: DraftPipeline;
  private readonly view: DraftView;
  private readonly page: PageVisibility;
  private readonly now: CurrentAsk;
  private readonly starve: StarveResume;
  private readonly offs: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private unavailable = false;
  private stopped = false;
  /** The playhead window and the plan identity of the last ask. */
  private focus: number | undefined;
  /** The window a stall waits for (it may be past the playhead's); its news counts as the playhead's. */
  private starvedOn: number | undefined;
  private base = '';
  private readonly editDelay = editDelays(DEBOUNCE_MS);

  constructor(
    private readonly store: Store,
    private readonly player: Player,
    options: ControllerOptions,
  ) {
    this.view = new DraftView({ player, createMedia: options.createMedia ?? createDraftMedia });
    this.page = options.page ?? documentPage();
    this.now = new CurrentAsk(store, player);
    this.starve = new StarveResume(player.video);
    this.pipeline = createDraftPipeline({
      draft: options.draft ?? api.draft,
      bytes: options.bytes ?? fetchBytes,
      onWindow: (w) => void this.onWindow(w),
      onAudio: (a) => {
        this.view.setAudio(a);
      },
      onFailed: this.onWindowFailed.bind(this),
      onUnavailable: this.markUnavailable.bind(this),
    });
  }

  start(): void {
    // Edits before the mode: a plan that just arrived asks at once instead of after the quiet.
    const follows: [(s: StudioState) => readonly unknown[], () => void][] = [
      [
        (s) => [s.planId, s.plan, s.issues, s.renderOptions, s.previewCanvas, s.analysis],
        this.onEdit.bind(this),
      ],
      [(s) => [s.previewMode, s.planId === undefined], this.onMode.bind(this)],
      [(s) => [s.render.status === 'running'], this.onRender.bind(this)],
      [(s) => [s.previewMode === 'draft' && !draftFallsBack(s)], this.onShown.bind(this)],
    ];
    for (const [pick, run] of follows) this.offs.push(follow(this.store, pick, run));
    const { store, player } = this;
    const retry = { retry: this.retry.bind(this), canRetry: () => !this.unavailable };
    this.offs.push(
      ...followRetry({ store, player, ...retry }),
      this.page.onChange(this.onVisible.bind(this)),
    );
    player.onSeeking(this.onSeeking.bind(this));
    player.onWaiting(this.onWaiting.bind(this));
    player.onTime(() => {
      this.onTime(false);
    });
    for (const type of ['play', 'ratechange'] as const)
      on(player.video, type, () => {
        this.onTime(true);
      });
    this.onMode(); // a Studio opened with a plan leaves 'off' at once
  }

  stop(): void {
    this.stopped = true;
    this.halt();
    for (const off of this.offs) off();
    this.view.close();
  }

  private dispatch(event: PreviewEvent): void {
    if (this.stopped) return;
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
    this.dispatchPlan();
    if (this.store.get().render.status === 'running')
      this.dispatch({ type: 'render', running: true });
    if (this.page.hidden()) this.dispatch({ type: 'visible', visible: false });
  }

  private dispatchPlan(): void {
    const error = firstError(this.store.get());
    this.dispatch(error === undefined ? { type: 'plan' } : { type: 'plan', firstError: error });
  }

  /**
   * An edit: the old plan's answers are no use now. A revise answer (a new planId) asks almost
   * at once (QA NEW-4); options and canvas changes after the quiet time, so a run drafts once.
   */
  private onEdit(): void {
    if (this.unavailable || this.stopped) return;
    this.starvedOn = undefined;
    this.dispatchPlan();
    this.dispatch({ type: 'edited' });
    this.pipeline.stop();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.ask();
    }, this.editDelay(this.store.get().planId));
  }

  /** Retry (the badge button, or new assets while failed): the failed windows are asked again. */
  private retry(): void {
    if (this.unavailable || this.stopped) return;
    this.starvedOn = undefined;
    this.pipeline.retry();
    this.dispatch({ type: 'edited' });
    this.ask();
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
    this.starve.cancel();
  }

  /** A seek asks at once (last focus wins), unless an edit's quiet time is still running. */
  private onSeeking(): void {
    if (this.store.get().previewMode !== 'draft') return;
    this.starvedOn = undefined;
    this.view.ensureAudio(this.player.video.currentTime);
    if (this.timer === undefined) this.ask();
  }

  /** Each frame asks when the playhead's window changed; play and rate changes always ask. */
  private onTime(always: boolean): void {
    const current = this.now.get();
    if (current === undefined || this.timer !== undefined) return;
    if (this.store.get().previewMode !== 'draft') return;
    if (always || this.now.playheadWindow(current) !== this.focus) this.ask();
  }

  /** Stalled while playing: refill the audio; a missing window (here or next) starves the video. */
  private onWaiting(): void {
    const { video } = this.player;
    if (this.store.get().previewMode !== 'draft' || video.paused || !this.view.open) return;
    this.view.ensureAudio(video.currentTime);
    const current = this.now.get();
    if (current === undefined) return;
    const window = stalledOn(stallFacts({ current, now: this.now, view: this.view }));
    if (window === undefined) return;
    this.starvedOn = window;
    this.dispatch({ type: 'starved' });
    if (this.store.get().draft.status === 'starved') this.starve.pause();
    this.ask();
  }

  /** The playhead's window, or the window a stall waits for. */
  private isFocus(window: number, current: Current): boolean {
    return window === this.now.playheadWindow(current) || window === this.starvedOn;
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
    const current = this.now.get();
    if (!this.canAsk() || current === undefined) return;
    const { ask } = current;
    const focus = this.now.playheadWindow(current);
    this.prepare(ask, focus);
    this.focus = focus;
    const { video } = this.player;
    const missing = wantedWindows({
      playheadMs: Math.min(this.now.outputMs(current), ask.durationMs - 1),
      durationMs: ask.durationMs,
      ...(ask.frameMs === undefined ? {} : { frameMs: ask.frameMs }),
      playing: !video.paused,
      rate: video.playbackRate > 0 ? video.playbackRate : 1,
    }).filter((w) => !this.view.has(w, windowKey(ask, w)));
    // A window being appended is not asked again (fast scrubbing re-delivered it mid-append).
    const windows = missing.filter((w) => !this.view.busy(windowKey(ask, w)));
    // Ready once the window the player needs is held: the playhead's, or the one a stall waits for.
    const there = !missing.includes(this.starvedOn ?? focus);
    this.dispatch(there ? { type: 'windowReady', atPlayhead: true } : { type: 'drafting' });
    const report = this.starvedOn === undefined ? [focus] : [focus, this.starvedOn];
    this.pipeline.ask(ask, windows, { playhead: focus, report });
  }

  /** A new plan, canvas or options keeps only the playhead window; the duration follows. */
  private prepare(ask: PipelineAsk, focus: number): void {
    const base = windowKey(ask, 0);
    if (base !== this.base && this.base !== '') this.view.keepOnly(focus);
    this.base = base;
    this.view.setDuration(ask.durationMs / 1000);
  }

  /** The current ask when `w` belongs to it: an older plan's answer must never reach the picture. */
  private currentFor(w: DraftedWindow): Current | undefined {
    const current = this.now.get();
    if (!this.canAsk() || current === undefined) return undefined;
    return w.key === windowKey(current.ask, w.window) ? current : undefined;
  }

  private async onWindow(w: DraftedWindow): Promise<void> {
    const current = this.currentFor(w);
    if (current === undefined || this.view.busy(w.key)) return;
    if ((await this.appended(w, current)) !== 'ok') return;
    const atPlayhead = this.isFocus(w.window, current);
    this.dispatch({ type: 'windowReady', atPlayhead });
    if (!atPlayhead) return;
    if (w.window === this.starvedOn) this.starvedOn = undefined;
    this.starve.resume();
  }

  /**
   * Appends `w`. A window of this plan that did not land where it belongs (or threw) is rejected:
   * never delivered again until Retry. After an edit during the append it is just not this plan's.
   */
  private async appended(w: DraftedWindow, current: Current): Promise<AppendResult> {
    const shape = { aspect: current.ask.canvas, segments: current.segments };
    let result: AppendResult;
    try {
      result = await this.view.append(w, shape);
    } catch (error) {
      if (this.currentFor(w) !== undefined) this.pipeline.reject(w.key, w.window, message(error));
      return 'gone';
    }
    if (result === 'no-mse') this.markUnavailable();
    if (this.currentFor(w) === undefined) return 'gone';
    if (result === 'misplaced') this.pipeline.reject(w.key, w.window, MISPLACED);
    return result;
  }

  /** Only the playhead's window (or the one a stall waits for) fails the preview; others wait. */
  private onWindowFailed(error: string, window: number): void {
    const current = this.now.get();
    if (this.stopped || current === undefined) return;
    if (this.isFocus(window, current)) this.dispatch({ type: 'failed', error });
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
