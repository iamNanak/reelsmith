// Clip and plan routes: analyze, story, the saved analysis, plan_edit, revise, undo and redo.
import { pick, requireString, type Route, type RouteContext } from './http-kit.js';
import { outcomeBody, type ToolCaller, type ToolOutcome } from './tool-port.js';
import type { WorkFiles } from './work-files.js';

export interface BridgeDeps {
  readonly tools: ToolCaller;
  readonly files: WorkFiles;
  /** job_status wait per SSE poll. */
  readonly pollMs: number;
}

/** A tool answer plus, when it produced a plan, the saved plan itself. */
export async function withPlan(
  deps: BridgeDeps,
  req: { outcome: ToolOutcome; analysisId: string },
): Promise<Record<string, unknown>> {
  const body = outcomeBody(req.outcome);
  const planId = req.outcome.structured['planId'];
  if (req.outcome.isError || typeof planId !== 'string') return body;
  const plan = await deps.files.plan({ analysisId: req.analysisId, planId });
  return { ...body, plan };
}

async function openClip(deps: BridgeDeps, { body }: RouteContext) {
  const clipPath = requireString(body, 'path');
  const outcome = await deps.tools.call('analyze', { clipPath, ...pick(body, ['language']) });
  deps.files.allow(clipPath);
  return outcomeBody(outcome);
}

async function openLink(deps: BridgeDeps, { body }: RouteContext) {
  requireString(body, 'url');
  const outcome = await deps.tools.call('download_video', pick(body, ['url', 'from', 'to']));
  const path = outcome.structured['path'];
  if (!outcome.isError && typeof path === 'string') deps.files.allow(path);
  return outcomeBody(outcome);
}

async function story(deps: BridgeDeps, { body }: RouteContext) {
  requireString(body, 'script');
  const args = pick(body, ['script', 'title', 'pace', 'voiceoverPath', 'styleId']);
  return outcomeBody(await deps.tools.call('story', args));
}

async function analysis(deps: BridgeDeps, { params }: RouteContext) {
  const loaded = (await deps.files.analysis(params['id'] ?? '')) as {
    media?: { path?: unknown };
  };
  const path = loaded.media?.path;
  if (typeof path === 'string') deps.files.allow(path);
  return { ok: true, analysis: loaded };
}

async function getPlan(deps: BridgeDeps, { params }: RouteContext) {
  const ids = { analysisId: params['analysisId'] ?? '', planId: params['planId'] ?? '' };
  return { ok: true, planId: ids.planId, plan: await deps.files.plan(ids) };
}

/** The clip's saved history, so reopening a clip resumes at its current plan. */
async function history(deps: BridgeDeps, { params }: RouteContext) {
  const log = (await deps.files.revisions(params['analysisId'] ?? '')) as
    { entries?: unknown; cursor?: unknown } | undefined;
  return {
    ok: true,
    entries: Array.isArray(log?.entries) ? log.entries : [],
    cursor: log?.cursor ?? -1,
  };
}

async function planEdit(deps: BridgeDeps, { body }: RouteContext) {
  const analysisId = requireString(body, 'analysisId');
  const outcome = await deps.tools.call('plan_edit', { plan: body['plan'] });
  return withPlan(deps, { outcome, analysisId });
}

async function revise(deps: BridgeDeps, { body }: RouteContext) {
  const analysisId = requireString(body, 'analysisId');
  const args = {
    planId: requireString(body, 'planId'),
    ...pick(body, ['commands', 'description']),
  };
  return withPlan(deps, { outcome: await deps.tools.call('revise', args), analysisId });
}

function step(direction: 'undo' | 'redo') {
  return async (deps: BridgeDeps, { body }: RouteContext) => {
    const analysisId = requireString(body, 'analysisId');
    const outcome = await deps.tools.call(direction, { planId: requireString(body, 'planId') });
    return withPlan(deps, { outcome, analysisId });
  };
}

async function moments(deps: BridgeDeps, { body }: RouteContext) {
  const analysisId = requireString(body, 'analysisId');
  return outcomeBody(await deps.tools.call('find_visual_moments', { analysisId }));
}

async function cloneStyle(deps: BridgeDeps, { body }: RouteContext) {
  requireString(body, 'name');
  return outcomeBody(
    await deps.tools.call('clone_style', pick(body, ['files', 'name', 'profileId'])),
  );
}

type DepsHandler = (deps: BridgeDeps, ctx: RouteContext) => Promise<unknown>;

export function planRoutes(deps: BridgeDeps): Route[] {
  const bind = (handler: DepsHandler) => (ctx: RouteContext) => handler(deps, ctx);
  return [
    { method: 'POST', path: '/api/open', handler: bind(openClip) },
    { method: 'POST', path: '/api/open-link', handler: bind(openLink) },
    { method: 'POST', path: '/api/story', handler: bind(story) },
    { method: 'GET', path: '/api/analysis/:id', handler: bind(analysis) },
    { method: 'GET', path: '/api/plan/:analysisId/:planId', handler: bind(getPlan) },
    { method: 'GET', path: '/api/history/:analysisId', handler: bind(history) },
    { method: 'POST', path: '/api/plan', handler: bind(planEdit) },
    { method: 'POST', path: '/api/revise', handler: bind(revise) },
    { method: 'POST', path: '/api/undo', handler: bind(step('undo')) },
    { method: 'POST', path: '/api/redo', handler: bind(step('redo')) },
    { method: 'POST', path: '/api/moments', handler: bind(moments) },
    { method: 'POST', path: '/api/clone-style', handler: bind(cloneStyle) },
  ];
}
