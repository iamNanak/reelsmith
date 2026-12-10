import { ok, type EditPlan, type EngineError, type Result } from '@reelsmith/schema';
import { directBroll } from '../domain/broll-director.js';
import { featuredSpans } from '../domain/broll-fit.js';
import { liveWords, outputMs } from '../domain/broll-plan.js';
import { brollPlanIdFromHash, type StoredBrollPlan } from '../domain/broll-plan-record.js';
import { cadenceLeft, resolveCadence, type CadenceInput } from '../domain/director-cadence.js';
import { BROLL_ROUTES, type BrollRoute } from '../domain/director-types.js';
import { canonicalJson } from '../domain/plan-input.js';
import type { VisualCatalog } from '../ports/catalog.port.js';
import type { Hasher, WorkStore } from '../ports/work-store.port.js';

export interface DirectorDeps {
  readonly work: WorkStore;
  readonly visuals: VisualCatalog;
  readonly hasher: Hasher;
}

export interface PlanBrollRequest {
  readonly analysisId: string;
  readonly planId?: string | undefined;
  readonly cadence?: CadenceInput;
  /** Routes the director may use; `generate` is never chosen whatever is passed. */
  readonly routes?: readonly BrollRoute[] | undefined;
}

async function loadPlan(
  deps: DirectorDeps,
  planId?: string,
): Promise<Result<EditPlan | undefined, EngineError>> {
  return planId === undefined ? ok(undefined) : deps.work.loadPlan(planId);
}

function allowedRoutes(routes: PlanBrollRequest['routes']): Set<BrollRoute> {
  return new Set((routes ?? BROLL_ROUTES).filter((route) => route !== 'generate'));
}

/** What the director takes from the plan: emphasis, spellings, visuals and featured cues. */
function fromPlan(plan: EditPlan | undefined) {
  return {
    emphasis: new Set(plan?.captions.emphasis ?? []),
    replace: plan?.captions.replace ?? [],
    avoid: (plan?.visuals ?? []).map((v) => v.anchor),
    cues: plan === undefined ? [] : featuredSpans(plan),
  };
}

/**
 * The director's plan for a clip (after the plan's cuts, clear of its visuals), saved for
 * approval. Pure rules over the transcript: nothing is fetched here.
 */
export async function planBroll(
  deps: DirectorDeps,
  req: PlanBrollRequest,
): Promise<Result<StoredBrollPlan, EngineError>> {
  const stored = await deps.work.loadAnalysis(req.analysisId);
  if (!stored.ok) return stored;
  const plan = await loadPlan(deps, req.planId);
  if (!plan.ok) return plan;
  const { analysis } = stored.value;
  const all = analysis.transcript.words;
  const cadence = cadenceLeft(resolveCadence(req.cadence), plan.value?.visuals?.length ?? 0);
  const routes = allowedRoutes(req.routes);
  const durationMs = outputMs(analysis.media.durationMs, plan.value);
  const result = directBroll({
    words: liveWords(all, plan.value),
    durationMs,
    moments: deps.visuals.findMoments(all),
    ...fromPlan(plan.value),
    cadence,
    routes,
  });
  const body = { analysisId: req.analysisId, planId: req.planId, cadence, routes: [...routes] };
  const id = brollPlanIdFromHash(
    deps.hasher.sha256Hex(canonicalJson({ ...body, beats: result.beats })),
  );
  const saved: StoredBrollPlan = {
    version: 1,
    id,
    analysisId: req.analysisId,
    ...(req.planId === undefined ? {} : { planId: req.planId }),
    cadence,
    routes: [...routes],
    durationMs,
    ...result,
  };
  await deps.work.saveBrollPlan(saved);
  return ok(saved);
}
