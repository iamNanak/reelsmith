import { err, ok, type EngineError, type RenderReport, type Result } from '@reelsmith/schema';

export type JobKind = 'analyze' | 'render';
export type JobState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface JobInput {
  /** analyze: the resolved, real clip path. */
  readonly clipPath?: string;
  readonly language?: string;
  /** render: the stored plan to render. */
  readonly planId?: string;
}

export interface JobResult {
  readonly analysisId?: string;
  readonly outputPath?: string;
  readonly report?: RenderReport;
}

/**
 * One unit of heavy work (an analysis or a render). Persisted as JSON after every change, so
 * another server process (a second host app) and a restarted server can read it.
 */
export interface Job {
  readonly id: string;
  readonly kind: JobKind;
  /** Jobs with the same key are the same work: same planId, or same clip file. */
  readonly key: string;
  readonly state: JobState;
  readonly stage: string;
  readonly percent: number;
  /** The server process that runs it; when that pid is gone the job can never finish. */
  readonly ownerPid: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly input: JobInput;
  /** Where a render writes (`<outputPath>.part` until done); set when it starts running. */
  readonly outputPath?: string;
  readonly result?: JobResult;
  readonly error?: EngineError;
}

export type JobEvent =
  | { readonly type: 'start'; readonly outputPath?: string }
  | { readonly type: 'progress'; readonly stage: string; readonly percent: number }
  | { readonly type: 'succeed'; readonly result: JobResult }
  | { readonly type: 'fail'; readonly error: EngineError }
  | { readonly type: 'cancel' };

export function isTerminal(state: JobState): boolean {
  return state === 'succeeded' || state === 'failed' || state === 'cancelled';
}

/**
 * The job state machine: queued → running(stage, %) → succeeded | failed | cancelled.
 * A queued job may also fail (server restart) or be cancelled. Terminal jobs never change.
 * Progress never goes backwards.
 */
export function applyJobEvent(job: Job, event: JobEvent, at: string): Result<Job, string> {
  if (isTerminal(job.state)) {
    return err(`job ${job.id} is already ${job.state}`);
  }
  const next = nextJob(job, event);
  if (next === undefined) {
    return err(`cannot ${event.type} job ${job.id} while it is ${job.state}`);
  }
  return ok({ ...next, updatedAt: at });
}

function nextJob(job: Job, event: JobEvent): Job | undefined {
  switch (event.type) {
    case 'start':
      return job.state === 'queued' ? started(job, event.outputPath) : undefined;
    case 'progress':
      return job.state === 'running' ? progressed(job, event) : undefined;
    case 'succeed':
      return job.state === 'running'
        ? { ...job, state: 'succeeded', stage: 'done', percent: 100, result: event.result }
        : undefined;
    case 'fail':
      return { ...job, state: 'failed', stage: 'failed', error: event.error };
    case 'cancel':
      return { ...job, state: 'cancelled', stage: 'cancelled' };
  }
}

function started(job: Job, outputPath: string | undefined): Job {
  const base: Job = { ...job, state: 'running', stage: 'starting', percent: 0 };
  return outputPath === undefined ? base : { ...base, outputPath };
}

function progressed(job: Job, event: { stage: string; percent: number }): Job {
  const percent = Math.min(99, Math.max(job.percent, Math.round(event.percent)));
  return { ...job, stage: event.stage, percent };
}

/** Deterministic job ids: the same work gets the same id; a forced re-run adds `-2`, `-3`… */
export function jobIdFor(kind: JobKind, keyHash: string, attempt: number): string {
  const prefix = kind === 'render' ? 'rj' : 'aj';
  const base = `${prefix}-${keyHash.slice(0, 12)}`;
  return attempt <= 1 ? base : `${base}-${String(attempt)}`;
}

/** A finished or still-running job with the same key can be reused instead of redone. */
export function isReusable(job: Job): boolean {
  return job.state === 'queued' || job.state === 'running' || job.state === 'succeeded';
}
