import { MAX_CLIP_MS } from '@reelsmith/analyze';
import type { EditPlan, EngineError, PlanIssue } from '@reelsmith/schema';
import type { FileInspector, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { checkClipFresh } from './clip-freshness.js';

/**
 * The analysis a plan names, when it exists, its clip is unchanged since analyze, and the clip
 * is short enough for a reel plan. Each failure is one error issue with the fix as its hint.
 */
export async function loadFreshAnalysis(
  deps: { readonly work: WorkStore; readonly files: FileInspector },
  plan: EditPlan,
): Promise<{ ok: true; analysis: StoredAnalysis } | { ok: false; issues: PlanIssue[] }> {
  const stored = await deps.work.loadAnalysis(plan.source.analysisId);
  if (!stored.ok) {
    const hint = `Run analyze on ${plan.source.path} again and use the analysisId it returns.`;
    return { ok: false, issues: [asIssue({ ...stored.error, hint }, 'source.analysisId')] };
  }
  const fresh = await checkClipFresh(deps.files, stored.value);
  if (!fresh.ok) {
    return { ok: false, issues: [asIssue(fresh.error, 'source.path')] };
  }
  const durationMs = stored.value.analysis.media.durationMs;
  if (durationMs > MAX_CLIP_MS) {
    return { ok: false, issues: [sourceTooLong(durationMs)] };
  }
  return { ok: true, analysis: stored.value };
}

/** A reel is edited from at most 3 minutes (0003); a longer source is cut into clips first. */
function sourceTooLong(durationMs: number): PlanIssue {
  const minutes = (durationMs / 60_000).toFixed(1);
  return {
    severity: 'error',
    code: 'SOURCE_TOO_LONG',
    path: 'source.analysisId',
    message: `The video is ${minutes} min; a reel plan takes at most ${String(MAX_CLIP_MS / 60_000)} min of source.`,
    hint: 'Call find_clips with this analysisId, then clip_to_plan with a clipId: it cuts the clip out and plans that.',
  };
}

function asIssue(error: EngineError, path: string): PlanIssue {
  const issue: PlanIssue = { severity: 'error', code: error.code, path, message: error.message };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}
