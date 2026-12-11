// Render is explicit: start it, follow its real progress over SSE, cancel it.
import type { EditPlan, PlanIssue } from '@reelsmith/schema';
import { toast } from './actions.js';
import { api, errorText, followJob, jobView, type RenderOutput, type ToolAnswer } from './api.js';
import { withoutDefaults } from './render-options.js';
import type { RenderState, Store } from './store.js';

function outputsOf(answer: Record<string, unknown>, plan: EditPlan): RenderOutput[] {
  const outputs = answer['outputs'];
  if (Array.isArray(outputs) && outputs.length > 0) return outputs as RenderOutput[];
  const path = answer['outputPath'];
  return typeof path === 'string' ? [{ canvas: plan.canvases[0] ?? '9:16', outputPath: path }] : [];
}

function setRender(store: Store, patch: Partial<RenderState>): void {
  store.set({ render: { ...store.get().render, ...patch } });
}

/** Options are not part of the plan, so a saved render of this plan may lack them: force it. */
function renderArgs(store: Store): { options: object; force: boolean } {
  const { planId, render, renderOptions } = store.get();
  const options = withoutDefaults(renderOptions);
  return { options, force: render.planId === planId || Object.keys(options).length > 0 };
}

export async function startRender(store: Store): Promise<void> {
  const { plan, planId, render } = store.get();
  if (plan === undefined || planId === undefined || render.status === 'running') return;
  const { options, force } = renderArgs(store);
  setRender(store, {
    status: 'running',
    job: { jobId: '', state: 'queued', stage: 'queued', percent: 0 },
    error: undefined,
  });
  try {
    const started = await api.render(planId, force, options);
    if (!started.ok && typeof started['jobId'] !== 'string') throw new Error(errorText(started));
    const done = started['state'] === 'succeeded' ? started : await follow(store, started);
    finish(store, { answer: done, plan, planId });
  } catch (error) {
    setRender(store, {
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
    });
    toast(store, `Render failed: ${store.get().render.error ?? ''}`, 'error');
  }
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
  req: { answer: Record<string, unknown>; plan: EditPlan; planId: string },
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
    warnings: (answer['warnings'] as PlanIssue[] | undefined) ?? [],
  });
  toast(store, 'Render finished');
}

export async function cancelRender(store: Store): Promise<void> {
  const jobId = store.get().render.job?.jobId;
  if (jobId === undefined || jobId === '') return;
  await api.cancel(jobId);
}
