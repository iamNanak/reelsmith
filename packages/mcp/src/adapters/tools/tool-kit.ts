import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type {
  CallToolResult,
  ServerNotification,
  ServerRequest,
} from '@modelcontextprotocol/sdk/types.js';
import type { EngineError } from '@reelsmith/schema';
import type { Services } from '../../application/services.js';
import { isTerminal, type Job } from '../../domain/job.js';
import { shouldSendProgress } from '../../domain/naming.js';

export type ToolExtra = RequestHandlerExtra<ServerRequest, ServerNotification>;
type Content = CallToolResult['content'][number];

export function textResult(
  text: string,
  structured?: Record<string, unknown>,
  extra: Content[] = [],
): CallToolResult {
  const content: Content[] = [{ type: 'text', text }, ...extra];
  return structured === undefined ? { content } : { content, structuredContent: structured };
}

function errorText(error: EngineError): string {
  return error.hint === undefined
    ? `${error.code}: ${error.message}`
    : `${error.code}: ${error.message}\nhint: ${error.hint}`;
}

export function errorResult(error: EngineError): CallToolResult {
  return {
    content: [{ type: 'text', text: errorText(error) }],
    structuredContent: { error },
    isError: true,
  };
}

/**
 * Sends `notifications/progress` for a job while a call waits on it, but only when the host
 * asked for progress (it sent a progressToken), and at most once a second.
 */
function progressReporter(services: Services, extra: ToolExtra): (job: Job) => void {
  const token = extra._meta?.progressToken;
  if (token === undefined) {
    return () => undefined;
  }
  let last: { atMs: number; percent: number } | undefined;
  return (job) => {
    const next = { atMs: services.clock.now(), percent: job.percent };
    if (!shouldSendProgress(last, next)) {
      return;
    }
    last = next;
    const params = {
      progressToken: token,
      progress: job.percent,
      total: 100,
      message: `${job.kind}: ${job.stage}`,
    };
    extra.sendNotification({ method: 'notifications/progress', params }).catch((error: unknown) => {
      services.logger.warn('progress notification failed', { error: String(error) });
    });
  };
}

/**
 * Waits up to `waitMs` for the job, reporting progress. When the host cancels the call only
 * the wait ends; the job keeps running and job_status can still see it.
 */
export async function waitForJob(req: {
  services: Services;
  job: Job;
  extra: ToolExtra;
  waitMs: number;
}): Promise<Job> {
  const { services, job, extra } = req;
  const report = progressReporter(services, extra);
  report(job);
  if (isTerminal(job.state)) {
    return job;
  }
  const waited = await services.queue.waitFor(job.id, {
    waitMs: req.waitMs,
    signal: extra.signal,
    onUpdate: report,
  });
  return waited ?? job;
}

/** Plain-text and structured description of a job, with what to do next. */
export function describeJob(services: Services, job: Job): CallToolResult {
  const ahead = services.queue.jobsAhead(job.id);
  const structured: Record<string, unknown> = {
    jobId: job.id,
    kind: job.kind,
    state: job.state,
    stage: job.stage,
    percent: job.percent,
    ...(ahead === undefined ? {} : { jobsAhead: ahead }),
    ...(job.result?.outputPath === undefined ? {} : { outputPath: job.result.outputPath }),
    ...(job.result?.analysisId === undefined ? {} : { analysisId: job.result.analysisId }),
    ...(job.error === undefined ? {} : { error: job.error }),
  };
  const result = textResult(jobLines(services, job, ahead).join('\n'), structured);
  return job.state === 'failed' ? { ...result, isError: true } : result;
}

function jobLines(services: Services, job: Job, ahead: number | undefined): string[] {
  const lines = [`jobId: ${job.id} (${job.kind})`, `state: ${stateText(job, ahead)}`];
  if (job.result?.outputPath !== undefined) {
    lines.push(
      `output: ${job.result.outputPath}`,
      'next: call look with this jobId to check the reel.',
    );
  }
  if (job.result?.analysisId !== undefined) {
    lines.push(
      `analysisId: ${job.result.analysisId}`,
      'next: call analyze again with the same clipPath to get the transcript (instant now).',
    );
  }
  if (job.error !== undefined) {
    lines.push(`error: ${errorText(job.error)}`);
  }
  if (!isTerminal(job.state)) {
    const seconds = String(Math.round(services.config.waitMs / 1000));
    lines.push(
      `next: call job_status with jobId "${job.id}"; it waits up to ${seconds} s for the job to finish.`,
    );
  }
  return lines;
}

function stateText(job: Job, ahead: number | undefined): string {
  if (job.state === 'queued') {
    return ahead === undefined || ahead === 0 ? 'queued' : `queued (${String(ahead)} ahead)`;
  }
  return job.state === 'running' ? `running · ${job.stage} ${String(job.percent)}%` : job.state;
}
