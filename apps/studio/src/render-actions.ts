// Render is explicit: start it, follow its real progress over SSE, cancel it.
import type { EditPlan, PlanIssue } from '@reelsmith/schema';
import { toast } from './actions.js';
import { api, errorText, followJob, jobView, type RenderOutput, type ToolAnswer } from './api.js';
import { withoutDefaults } from './render-options.js';
import type { RenderState, Store, StudioState } from './store.js';

function outputsOf(answer: Record<string, unknown>, plan: EditPlan): RenderOutput[] {
  const outputs = answer['outputs'];
  if (Array.isArray(outputs) && outputs.length > 0) return outputs as RenderOutput[];
  const path = answer['outputPath'];
  return typeof path === 'string' ? [{ canvas: plan.canvases[0] ?? '9:16', outputPath: path }] : [];
}

function setRender(store: Store, patch: Partial<RenderState>): void {
  store.set({ render: { ...store.get().render, ...patch } });
}

export type RenderOutcome = 'reused' | 'follow' | 'done';

/**
 * What the first render answer means. A finished answer to a request that did not force is the
 * saved reel of this edit, not a new one. (The job answer has no timestamps to prove it older.)
 */
export function renderOutcome(first: Record<string, unknown>, force: boolean): RenderOutcome {
  if (first['state'] !== 'succeeded') return 'follow';
  return force ? 'done' : 'reused';
}

/** Only "Render again" forces a new copy; options are part of the render key already. */
export function renderArgs(
  state: Pick<StudioState, 'renderOptions'>,
  again: boolean,
): { options: object; force: boolean } {
  return { options: withoutDefaults(state.renderOptions), force: again };
}

export async function startRender(
  store: Store,
  opts?: { readonly again?: boolean },
): Promise<void> {
  const { plan, planId, render } = store.get();
  if (plan === undefined || planId === undefined || render.status === 'running') return;
  const { options, force } = renderArgs(store.get(), opts?.again === true);
  setRender(store, {
    status: 'running',
    job: { jobId: '', state: 'queued', stage: 'queued', percent: 0 },
    error: undefined,
    attemptPlanId: planId,
    attemptForce: force,
  });
  try {
    const started = await api.render(planId, force, options);
    if (!started.ok && typeof started['jobId'] !== 'string') throw new Error(errorText(started));
    const outcome = renderOutcome(started, force);
    const answer = outcome === 'follow' ? await follow(store, started) : started;
    finish(store, { answer, plan, planId, reused: outcome === 'reused' });
  } catch (error) {
    fail(store, error);
  }
}

function fail(store: Store, error: unknown): void {
  setRender(store, {
    status: 'failed',
    error: error instanceof Error ? error.message : String(error),
  });
  toast(store, `Render failed: ${store.get().render.error ?? ''}`, 'error');
}

async function follow(store: Store, started: ToolAnswer): Promise<Record<string, unknown>> {
  const job = jobView(started);
  setRender(store, { job, jobId: job.jobId });
  return followJob(job.jobId, (next) => {
    setRender(store, { job: next });
  });
}

function finish(
  store: Store,
  req: { answer: Record<string, unknown>; plan: EditPlan; planId: string; reused: boolean },
) {
  const { answer } = req;
  const state = typeof answer['state'] === 'string' ? answer['state'] : '';
  const job = jobView(answer);
  if (state === 'cancelled') {
    setRender(store, { status: 'cancelled', job });
    toast(store, 'Render cancelled');
    return;
  }
  if (state !== 'succeeded') throw new Error(errorText(answer as ToolAnswer));
  setRender(store, {
    status: 'done',
    job,
    jobId: job.jobId,
    outputs: outputsOf(answer, req.plan),
    plan: req.plan,
    planId: req.planId,
    reused: req.reused,
    warnings: (answer['warnings'] as PlanIssue[] | undefined) ?? [],
  });
  toast(store, req.reused ? "Already rendered — this edit's reel is shown" : 'Render finished');
}

export async function cancelRender(store: Store): Promise<void> {
  const jobId = store.get().render.job?.jobId;
  if (jobId === undefined || jobId === '') return;
  await api.cancel(jobId);
}
