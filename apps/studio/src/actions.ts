// What the UI does: open a clip, edit through revise, undo/redo, change the plan directly.
// Rendering lives in render-actions.ts.
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import { api, errorText, followJob, jobView, type PlanAnswer, type ToolAnswer } from './api.js';
import { historyState, type Edit } from './commands.js';
import { needsPicking } from './pick-model.js';
import { OpenFailedError, failureFromAnswer, failureFromError } from './open-failure.js';
import { localIssues, mergeIssues, starterPlan, starterStyleId } from './plan-model.js';
import { initialState, type Store } from './store.js';

export function toast(store: Store, text: string, kind: 'info' | 'error' = 'info'): void {
  store.set({ toast: { text, kind } });
}

/** Runs an analyze-like job: the first answer, or wait for its job and ask again (instant). */
async function untilAnalysed(store: Store, ask: () => Promise<ToolAnswer>): Promise<string> {
  const first = await ask();
  if (typeof first['analysisId'] === 'string') return first['analysisId'];
  if (!first.ok || typeof first['jobId'] !== 'string') throw new Error(errorText(first));
  store.set({ analyzeJob: jobView(first) });
  const done = await followJob(first['jobId'], (job) => {
    store.set({ analyzeJob: job });
  });
  if (done['state'] !== 'succeeded') throw new Error(errorText(done as ToolAnswer));
  const again = await ask();
  if (typeof again['analysisId'] !== 'string') throw new Error(errorText(again));
  return again['analysisId'];
}

/** Opens a clip; `sourceTitle` names a downloaded video (a plain open clears an old one). */
export async function openClip(
  store: Store,
  ask: () => Promise<ToolAnswer>,
  sourceTitle?: string,
): Promise<void> {
  store.set({
    phase: 'analyzing',
    busy: 'Analysing the clip',
    analyzeJob: undefined,
    sourceTitle,
    openError: undefined,
  });
  try {
    const analysisId = await untilAnalysed(store, ask);
    const [{ analysis }, assets] = await Promise.all([api.analysis(analysisId), api.assets()]);
    store.set({ analysis, assets, render: { status: 'idle', outputs: [], warnings: [] } });
    const answer = await firstPlan(analysisId, {
      analysis,
      styleId: starterStyleId(assets.styles),
    });
    if (answer === undefined) {
      startPicking(store);
      return;
    }
    // A refused first plan is reported on the open card, not as a toast.
    if (!answer.ok || answer.plan === undefined || answer.planId === undefined)
      throw new OpenFailedError(failureFromAnswer(answer, 'The first edit plan was refused.'));
    applyAnswer(store, answer, 'Opened the clip');
    store.set({ phase: 'ready', busy: undefined });
  } catch (error) {
    store.set({ phase: 'empty', busy: undefined, openError: failureFromError(error) });
  }
}

/** A source too long for one reel: the "Pick a moment" screen, with no plan of another clip. */
function startPicking(store: Store): void {
  store.set({
    phase: 'picking',
    busy: undefined,
    plan: undefined,
    planId: undefined,
    issues: [],
    history: initialState.history,
    lastChanges: [],
  });
}

/**
 * Resumes the clip's current plan from its saved history, else starts a plain one. Undefined
 * when the source is too long for a whole-video plan (plan_edit would refuse it): pick a moment.
 */
async function firstPlan(
  analysisId: string,
  req: { analysis: Analysis; styleId: string },
): Promise<PlanAnswer | undefined> {
  const log = await api.history(analysisId);
  const current = log.entries[log.cursor];
  if (current === undefined && needsPicking(req.analysis)) return undefined;
  if (current === undefined)
    return api.planEdit(analysisId, starterPlan(req.analysis, req.styleId));
  const history = log.entries.map(
    (e, i) =>
      `  ${String(i)}. ${e.description} (${e.planId})${i === log.cursor ? '  ← current' : ''}`,
  );
  const saved = await api.plan(analysisId, current.planId);
  return { ...saved, history, changes: [`Resumed: ${current.description}`] };
}

function rejectAnswer(store: Store, answer: PlanAnswer): void {
  const issues = answer.issues ?? [];
  store.set({ issues: mergeIssues(issues, store.get().issues), busy: undefined });
  toast(store, issues[0]?.message ?? errorText(answer), 'error');
}

/** Puts a plan answer into the state; false (with the issues shown) when the edit was rejected. */
export function applyAnswer(store: Store, answer: PlanAnswer, fallback: string): boolean {
  const { analysis } = store.get();
  const { plan, planId } = answer;
  if (!answer.ok || plan === undefined || planId === undefined || analysis === undefined) {
    rejectAnswer(store, answer);
    return false;
  }
  const history = answer.history ?? store.get().history.lines;
  store.set({
    plan,
    planId,
    issues: mergeIssues(answer.warnings ?? [], localIssues(plan, analysis)),
    history: { ...historyState(history), lines: history },
    lastChanges: answer.changes ?? [fallback],
    busy: undefined,
  });
  return true;
}

export function ids(store: Store): { analysisId: string; planId: string } | undefined {
  const { analysis, planId } = store.get();
  return analysis === undefined || planId === undefined
    ? undefined
    : { analysisId: analysis.id, planId };
}

export function applyEdit(store: Store, edit: Edit | undefined): Promise<boolean> {
  return queued(store, () => runEdit(store, edit));
}

async function runEdit(store: Store, edit: Edit | undefined): Promise<boolean> {
  const current = ids(store);
  if (edit === undefined || current === undefined || edit.commands.length === 0) return false;
  store.set({ busy: edit.description });
  try {
    const answer = await api.revise({
      ...current,
      commands: edit.commands,
      description: edit.description.slice(0, 120),
    });
    const applied = applyAnswer(store, answer, edit.description);
    if (applied) toast(store, edit.description);
    return applied;
  } catch (error) {
    failedCall(store, error);
    return false;
  } finally {
    store.set({ busy: undefined });
  }
}

/** Undo or redo, after any change still running; it starts from the plan that change left. */
export function step(store: Store, direction: 'undo' | 'redo'): Promise<void> {
  return queued(store, () => runStep(store, direction));
}

async function runStep(store: Store, direction: 'undo' | 'redo'): Promise<void> {
  const current = ids(store);
  const { history } = store.get();
  const allowed = direction === 'undo' ? history.canUndo : history.canRedo;
  if (current === undefined || !allowed) return;
  store.set({ busy: direction === 'undo' ? 'Undoing' : 'Redoing' });
  try {
    const answer = await (direction === 'undo' ? api.undo : api.redo)(
      current.analysisId,
      current.planId,
    );
    if (applyAnswer(store, answer, direction))
      toast(store, typeof answer['description'] === 'string' ? answer['description'] : direction);
  } catch (error) {
    failedCall(store, error);
  } finally {
    store.set({ busy: undefined });
  }
}

/**
 * Edits with no revise op (reframe, style profile) go through plan_edit with the whole plan.
 * That saves a new plan outside the revise history, so undo starts again from it.
 */
export function replacePlan(
  store: Store,
  change: (plan: EditPlan) => EditPlan,
  label: string,
): Promise<void> {
  return queued(store, () => runReplace(store, { change, label }));
}

async function runReplace(
  store: Store,
  req: { change: (plan: EditPlan) => EditPlan; label: string },
): Promise<void> {
  const { plan, analysis } = store.get();
  if (plan === undefined || analysis === undefined) return;
  store.set({ busy: req.label });
  try {
    const answer = await api.planEdit(analysis.id, req.change(plan));
    if (applyAnswer(store, { ...answer, history: [] }, req.label)) toast(store, req.label);
  } catch (error) {
    failedCall(store, error);
  } finally {
    store.set({ busy: undefined });
  }
}

function failedCall(store: Store, error: unknown): void {
  toast(store, error instanceof Error ? error.message : String(error), 'error');
}

/**
 * Plan changes (revise, undo, redo, replace) run one at a time in the order asked, so fast
 * presses never send a planId an earlier change has already moved past. Each store has its own
 * line; a change that fails does not stop the ones after it.
 */
const lines = new WeakMap<Store, Promise<unknown>>();

function queued<T>(store: Store, run: () => Promise<T>): Promise<T> {
  const next = (lines.get(store) ?? Promise.resolve()).then(run);
  lines.set(
    store,
    next.catch(() => undefined),
  );
  return next;
}

export function rejectedIssues(store: Store): readonly PlanIssue[] {
  return store.get().issues.filter((i) => i.severity === 'error');
}
