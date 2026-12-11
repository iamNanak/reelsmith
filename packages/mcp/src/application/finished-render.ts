import {
  engineError,
  err,
  ok,
  type Canvas,
  type EngineError,
  type FrameRate,
  type RenderReport,
  type Result,
} from '@reelsmith/schema';
import type { Job, JobResult } from '../domain/job.js';

/** The first rendered canvas: its file names the exports, its report times them. */
export interface FirstOutput {
  readonly outputPath: string;
  readonly canvas: Canvas;
  readonly frameRate: FrameRate;
  readonly durationMs: number;
}

/** The first canvas of a finished render job, or why there is none. */
export function firstOutput(
  job: Job | undefined,
  call: { jobId: string; tool: string },
): Result<FirstOutput, EngineError> {
  const { jobId, tool } = call;
  const wrong = notARender(job, jobId);
  if (wrong !== undefined) return err(wrong);
  const state = job?.state ?? 'failed';
  const first = state === 'succeeded' ? firstOfResult(job?.result) : undefined;
  if (first === undefined) {
    return err(
      engineError(
        'JOB_NOT_FINISHED',
        notFinishedMessage(jobId, state),
        waiting(state)
          ? `Wait for it with job_status, then call ${tool} again.`
          : `Render the plan again, then call ${tool} with the new jobId.`,
      ),
    );
  }
  return ok({
    outputPath: first.outputPath,
    canvas: first.canvas,
    frameRate: first.report.frameRate,
    durationMs: first.report.durationMs,
  });
}

/** JOB_NOT_FOUND or JOB_NOT_RENDER, or undefined for a render job. */
function notARender(job: Job | undefined, jobId: string): EngineError | undefined {
  if (job === undefined) {
    return engineError(
      'JOB_NOT_FOUND',
      `There is no job "${jobId}".`,
      'Use the jobId returned by render.',
    );
  }
  if (job.kind === 'render') return undefined;
  return engineError(
    'JOB_NOT_RENDER',
    `Job "${jobId}" is a ${job.kind} job, not a render.`,
    'Pass the jobId returned by render.',
  );
}

/** `outputs[0]`, or the single `outputPath` + `report` of a result without `outputs`. */
function firstOfResult(
  result: JobResult | undefined,
): { outputPath: string; canvas: Canvas; report: RenderReport } | undefined {
  const first = result?.outputs?.[0];
  if (first !== undefined) {
    return first;
  }
  if (result?.outputPath === undefined || result.report === undefined) {
    return undefined;
  }
  // A result from before multi-canvas renders: one 9:16 reel.
  return { outputPath: result.outputPath, canvas: '9:16', report: result.report };
}

function notFinishedMessage(jobId: string, state: Job['state']): string {
  if (waiting(state)) return `Render "${jobId}" has not finished yet (${state}).`;
  if (state === 'succeeded') return `Render "${jobId}" succeeded but has no reel report to read.`;
  return `Render "${jobId}" did not finish (${state}).`;
}

function waiting(state: Job['state']): boolean {
  return state === 'queued' || state === 'running';
}
