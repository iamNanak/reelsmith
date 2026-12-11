// The studio's state: one object, replaced by `set`, with subscribers called after each change.
import type { Analysis, Canvas, EditPlan, PlanIssue, StyleProfile } from '@reelsmith/schema';
import type { AssetsInfo, JobView, RenderOutput } from './api.js';
import type { InstallRun } from './install-text.js';
import type { RenderOptions } from './render-options.js';
import type { Anchor } from './plan-slots.js';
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
  | 'export';

/** One comment in the producer thread and what became of it. */
export interface CommentEntry {
  readonly id: number;
  readonly text: string;
  readonly about: string;
  readonly status: 'pending' | 'applied' | 'rejected' | 'unclear';
  readonly detail?: string | undefined;
  readonly source?: string | undefined;
}

/** What the centre preview plays: live draft windows, the latest render, or the raw clip. */
export type PreviewMode = 'draft' | 'final' | 'raw';

/**
 * The draft preview's state (same shape as `PreviewState` in preview/preview-state.ts, which
 * owns the transitions); the badge shows `message ?? error`.
 */
export interface DraftPreview {
  readonly status:
    'off' | 'blocked' | 'stale' | 'drafting' | 'ready' | 'starved' | 'failed' | 'suspended';
  readonly message?: string;
  readonly error?: string;
  readonly suspendedBy?: 'render' | 'hidden';
}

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
  readonly warnings: readonly PlanIssue[];
  /** True when the shown reel is the saved render of this edit, not a new one. */
  readonly reused?: boolean | undefined;
}

export interface StudioState {
  readonly phase: 'empty' | 'analyzing' | 'ready';
  readonly analyzeJob?: JobView | undefined;
  readonly analysis?: Analysis | undefined;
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
  /** The draft preview's status, set by the draft controller. */
  readonly draft: DraftPreview;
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
  draft: { status: 'off' },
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
