import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { checkClipLength, needsCut, submitCut } from '../../application/clip-cut.js';
import { loadFreshAnalysis } from '../../application/find-clips.js';
import type { Services } from '../../application/services.js';
import type { Job } from '../../domain/job.js';
import { describeJob, errorResult, waitForJob, type ToolExtra } from './tool-kit.js';

export interface CutDone {
  readonly analysisId: string;
  readonly offsetMs: number;
  readonly path: string;
  readonly mode: 'copy' | 'encode';
}

/** No cut (a short source, or a problem clip_to_plan itself reports), a cut, or a reply now. */
export type CutStep =
  | { readonly kind: 'none' }
  | { readonly kind: 'cut'; readonly cut: CutDone }
  | { readonly kind: 'reply'; readonly reply: CallToolResult };

/**
 * A clip of a long source is cut out and analysed on its own first (a job: cut, whisper,
 * masks, face track); past the wait budget the agent gets the jobId and calls again.
 */
export async function cutStep(
  services: Services,
  args: { analysisId: string; clipId: string },
  extra: ToolExtra,
): Promise<CutStep> {
  const stored = await loadFreshAnalysis(services, args.analysisId);
  if (!stored.ok || !needsCut(stored.value.analysis)) return { kind: 'none' };
  const saved = await services.clips.loadClips(args.analysisId);
  const clip = saved?.clips.find((c) => c.id === args.clipId);
  if (clip === undefined) return { kind: 'none' };
  const fits = checkClipLength(clip);
  if (!fits.ok) return { kind: 'reply', reply: errorResult(fits.error) };
  const submitted = await submitCut(services, {
    analysis: stored.value.analysis,
    clipId: clip.id,
  });
  const job = await waitForJob({ services, job: submitted, extra, waitMs: services.config.waitMs });
  return stepOf(services, job);
}

function stepOf(services: Services, job: Job): CutStep {
  const { result } = job;
  if (job.state === 'failed' && job.error !== undefined) {
    return { kind: 'reply', reply: errorResult(job.error) };
  }
  if (job.state !== 'succeeded' || result?.cut === undefined || result.analysisId === undefined) {
    return { kind: 'reply', reply: describeJob(services, job) };
  }
  return { kind: 'cut', cut: { analysisId: result.analysisId, ...result.cut } };
}
