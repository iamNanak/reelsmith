// What the preview is doing, as one small state machine the Studio shows as a badge.

export type PreviewMode = 'draft' | 'final' | 'raw';
export type PreviewStatus =
  'off' | 'blocked' | 'stale' | 'drafting' | 'ready' | 'starved' | 'failed' | 'suspended';

export type SuspendReason = 'render' | 'hidden';

export interface PreviewState {
  readonly status: PreviewStatus;
  readonly message?: string;
  readonly error?: string;
  /** Every reason the preview is paused for; it resumes only when the last one ends. */
  readonly suspendedBy?: readonly SuspendReason[];
}

export type PreviewEvent =
  | { type: 'mode'; mode: PreviewMode }
  | { type: 'plan'; firstError?: string }
  | { type: 'edited' }
  | { type: 'drafting' }
  | { type: 'windowReady'; atPlayhead: boolean }
  | { type: 'starved' }
  | { type: 'failed'; error: string }
  | { type: 'unavailable' }
  | { type: 'render'; running: boolean }
  | { type: 'visible'; visible: boolean };

export const INITIAL_PREVIEW: PreviewState = { status: 'off' };

const UPDATING = 'Updating preview…';
const STALE: PreviewState = { status: 'stale', message: UPDATING };

/** Off, blocked by a plan error, or paused: nothing here moves until its own event says so. */
const idle = (s: PreviewState): boolean =>
  s.status === 'off' || s.status === 'blocked' || s.status === 'suspended';

function onMode(s: PreviewState, mode: PreviewMode): PreviewState {
  if (mode !== 'draft') return INITIAL_PREVIEW;
  return s.status === 'off' ? STALE : s;
}

function onPlan(s: PreviewState, firstError: string | undefined): PreviewState {
  if (s.status === 'off') return s;
  if (firstError !== undefined) return { status: 'blocked', error: firstError };
  return s.status === 'blocked' ? STALE : s;
}

function onReady(s: PreviewState, atPlayhead: boolean): PreviewState {
  if (!atPlayhead || s.status === 'off' || s.status === 'blocked' || s.status === 'suspended') {
    return s;
  }
  return { status: 'ready' };
}

const PAUSED: Record<SuspendReason, string> = {
  render: 'Paused while rendering',
  hidden: 'Paused while hidden',
};

function suspended(reasons: readonly SuspendReason[]): PreviewState {
  const first = reasons.includes('render') ? 'render' : 'hidden';
  return { status: 'suspended', suspendedBy: reasons, message: PAUSED[first] };
}

function suspend(s: PreviewState, reason: SuspendReason): PreviewState {
  if (s.status === 'off' || s.status === 'blocked') return s;
  const held = s.status === 'suspended' ? (s.suspendedBy ?? []) : [];
  if (held.includes(reason)) return s;
  return suspended(reason === 'render' ? [reason, ...held] : [...held, reason]);
}

/** Drops one reason; drafting starts again only when none is left. */
function resume(s: PreviewState, reason: SuspendReason): PreviewState {
  if (s.status !== 'suspended' || !(s.suspendedBy ?? []).includes(reason)) return s;
  const rest = (s.suspendedBy ?? []).filter((r) => r !== reason);
  return rest.length === 0 ? STALE : suspended(rest);
}

const onRender = (s: PreviewState, running: boolean) =>
  running ? suspend(s, 'render') : resume(s, 'render');

const onVisible = (s: PreviewState, visible: boolean) =>
  visible ? resume(s, 'hidden') : suspend(s, 'hidden');

function onFailed(s: PreviewState, error: string): PreviewState {
  return idle(s) ? s : { status: 'failed', error };
}

function onStarved(s: PreviewState): PreviewState {
  const live = s.status === 'ready' || s.status === 'stale' || s.status === 'drafting';
  return live ? { status: 'starved', message: 'Drafting…' } : s;
}

type Handlers = { [T in PreviewEvent['type']]: (s: PreviewState, e: never) => PreviewState };

const HANDLERS: Handlers = {
  mode: (s, e: { mode: PreviewMode }) => onMode(s, e.mode),
  plan: (s, e: { firstError?: string }) => onPlan(s, e.firstError),
  edited: (s) => (idle(s) ? s : STALE),
  drafting: (s) => (s.status === 'stale' ? { status: 'drafting', message: UPDATING } : s),
  windowReady: (s, e: { atPlayhead: boolean }) => onReady(s, e.atPlayhead),
  starved: onStarved,
  failed: (s, e: { error: string }) => onFailed(s, e.error),
  unavailable: (s) => onFailed(s, 'Draft preview unavailable'),
  render: (s, e: { running: boolean }) => onRender(s, e.running),
  visible: (s, e: { visible: boolean }) => onVisible(s, e.visible),
};

export function nextPreview(state: PreviewState, event: PreviewEvent): PreviewState {
  const handle = HANDLERS[event.type] as (s: PreviewState, e: PreviewEvent) => PreviewState;
  return handle(state, event);
}
