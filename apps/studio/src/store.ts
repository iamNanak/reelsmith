// The studio's state: one object, replaced by `set`, with subscribers called after each change.
import type { OpenFailure } from './open-failure.js';
import type { Analysis, Canvas, EditPlan, PlanIssue, StyleProfile } from '@reelsmith/schema';
import type { AssetsInfo, JobView, RenderOutput } from './api.js';
import type { InstallRun } from './install-text.js';
import type { RenderOptions } from './render-options.js';
import type { Anchor } from './plan-slots.js';
import { INITIAL_PREVIEW, type PreviewMode, type PreviewState } from './preview/preview-state.js';
import type { BrandKitView, Segment, VersionView } from './producer/producer-api.js';

export type TabId =
  | 'producer'
  | 'edit'
  | 'text'
  | 'featured'
  | 'camera'
  | 'look'
  | 'visuals'
  | 'broll'
  | 'research'
  | 'clips'
  | 'audio'
  | 'canvas'
  | 'brand'
  | 'versions'
  | 'export'
  | 'skills';

/** One comment in the producer thread and what became of it. */
export interface CommentEntry {
  readonly id: number;
  readonly text: string;
  readonly about: string;
  readonly status: 'pending' | 'applied' | 'rejected' | 'unclear';
  readonly detail?: string | undefined;
  readonly source?: string | undefined;
}

export type { PreviewMode } from './preview/preview-state.js';

export type RenderStatus = 'idle' | 'running' | 'done' | 'failed' | 'cancelled';

export interface RenderState {
  readonly status: RenderStatus;
  readonly job?: JobView | undefined;
  readonly jobId?: string | undefined;
  /** The planId of the shown render. */
  readonly planId?: string | undefined;
  readonly outputs: readonly RenderOutput[];
  /** The plan the shown video was rendered from: maps player time to source time. */
  readonly plan?: EditPlan | undefined;
  readonly error?: string | undefined;
  /** The planId the latest render was started for: a failure notice shows only for that edit. */
  readonly attemptPlanId?: string | undefined;
  /** Whether that attempt forced a new copy (Render again): Try again repeats the same kind. */
  readonly attemptForce?: boolean | undefined;
  readonly warnings: readonly PlanIssue[];
  /** True when the shown reel is the saved render of this edit, not a new one. */
  readonly reused?: boolean | undefined;
}

export interface StudioState {
  /** 'picking': a source longer than one reel waits for the person to pick a moment. */
  readonly phase: 'empty' | 'analyzing' | 'picking' | 'ready';
  readonly analyzeJob?: JobView | undefined;
  readonly analysis?: Analysis | undefined;
  /** The video's title when the source came from a link; any other open clears it. */
  readonly sourceTitle?: string | undefined;
  readonly planId?: string | undefined;
  readonly plan?: EditPlan | undefined;
  /** Warnings from plan_edit / revise, plus errors from a rejected edit. */
  readonly issues: readonly PlanIssue[];
  readonly history: {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly lines: readonly string[];
  };
  readonly assets?: AssetsInfo | undefined;
  readonly tab: TabId;
  readonly selection?: Anchor | undefined;
  readonly selectedItem?: string | undefined;
  readonly render: RenderState;
  readonly previewCanvas: Canvas;
  readonly busy?: string | undefined;
  readonly toast?: { readonly text: string; readonly kind: 'info' | 'error' } | undefined;
  /** Why the last open failed, shown on the open card until the next try. */
  readonly openError?: OpenFailure | undefined;
  readonly lastChanges: readonly string[];
  readonly comments: readonly CommentEntry[];
  readonly versions: readonly VersionView[];
  readonly brandKit?: BrandKitView | undefined;
  /** Where each joined clip starts and ends in the opened (joined) file. */
  readonly segments: readonly Segment[];
  /** The last style learned from a link or a reference file, waiting to be applied. */
  readonly learned?: { readonly profile: StyleProfile; readonly reference: string } | undefined;
  /** render's sound and look options for this clip (saved per clip by the bridge). */
  readonly renderOptions: RenderOptions;
  /** Bumped when a panel's own async state changes, so the inspector draws it again. */
  readonly panelTick: number;
  /** Music and asset downloads that follow a background job. */
  readonly installs: readonly InstallRun[];
  /** Draft / Final / Raw switch under the preview (saved in localStorage). */
  readonly previewMode: PreviewMode;
  /** The draft preview's status, set by the draft controller; the badge shows message ?? error. */
  readonly draft: PreviewState;
}

export const initialState: StudioState = {
  phase: 'empty',
  issues: [],
  history: { canUndo: false, canRedo: false, lines: [] },
  tab: 'edit',
  render: { status: 'idle', outputs: [], warnings: [] },
  previewCanvas: '9:16',
  lastChanges: [],
  comments: [],
  versions: [],
  segments: [],
  renderOptions: {},
  panelTick: 0,
  installs: [],
  previewMode: 'draft',
  draft: INITIAL_PREVIEW,
};

type Listener = (state: StudioState, previous: StudioState) => void;

export interface Store {
  get(): StudioState;
  set(patch: Partial<StudioState>): void;
  subscribe(listener: Listener): () => void;
}

export function createStore(initial: StudioState = initialState): Store {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set: (patch) => {
      const previous = state;
      state = { ...state, ...patch };
      for (const listener of listeners) listener(state, previous);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Subscribes to one slice; runs when it changes (by identity, or each element for arrays). */
export function watch<T>(store: Store, pickSlice: (s: StudioState) => T, run: (value: T) => void) {
  run(pickSlice(store.get()));
  return store.subscribe((state, previous) => {
    const next = pickSlice(state);
    if (!sameSlice(next, pickSlice(previous))) run(next);
  });
}

function sameSlice(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/**
 * Runs `run` when one of the picked values changes (by identity), compared with what THIS
 * follower saw last, never with the listener's `previous`: a store.set made inside another
 * listener re-notifies the outer set's later listeners with a stale `previous`, which would run
 * a `watch` twice. Does not run at once. Returns the unsubscribe.
 */
export function follow(
  store: Store,
  pick: (s: StudioState) => readonly unknown[],
  run: () => void,
): () => void {
  let last = pick(store.get());
  return store.subscribe((state) => {
    const next = pick(state);
    if (next.length === last.length && next.every((value, i) => value === last[i])) return;
    last = next;
    run();
  });
}
