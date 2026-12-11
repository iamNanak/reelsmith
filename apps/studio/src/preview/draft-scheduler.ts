// Runs draft requests one at a time, playhead window first. The caller states which jobs it wants
// right now; anything running that is no longer wanted is aborted, and a late answer for it is dropped.

export interface DraftJob {
  readonly key: string;
  readonly window: number;
}

export interface SchedulerDeps<R> {
  fetch(job: DraftJob, signal: AbortSignal): Promise<R>;
  onReady(job: DraftJob, result: R): void;
  onFailed(job: DraftJob, error: Error): void;
  /** Default: error.name === 'AbortError'. */
  isAbort?(error: unknown): boolean;
}

export interface DraftScheduler {
  /** The jobs wanted now, most urgent first. Replaces the previous list. */
  want(jobs: readonly DraftJob[]): void;
  /** Abort what runs and forget what is wanted. */
  stop(): void;
  readonly busy: boolean;
}

const RETRIES = 1;

interface Run {
  readonly job: DraftJob;
  readonly controller: AbortController;
}

const defaultIsAbort = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError';

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

class Scheduler<R> implements DraftScheduler {
  private wanted: readonly DraftJob[] = [];
  private running: Run | undefined;
  private readonly isAbort: (error: unknown) => boolean;

  constructor(private readonly deps: SchedulerDeps<R>) {
    this.isAbort = deps.isAbort?.bind(deps) ?? defaultIsAbort;
  }

  get busy(): boolean {
    return this.running !== undefined;
  }

  want(jobs: readonly DraftJob[]): void {
    this.wanted = jobs;
    const run = this.running;
    if (run !== undefined && !jobs.some((j) => j.key === run.job.key)) this.abortRunning();
    this.pump();
  }

  stop(): void {
    this.wanted = [];
    this.abortRunning();
  }

  private abortRunning(): void {
    this.running?.controller.abort();
    this.running = undefined;
  }

  /** A run is current while it is the one running and its job is still wanted. */
  private current(run: Run): boolean {
    return this.running === run && this.wanted.some((j) => j.key === run.job.key);
  }

  private finish(run: Run): void {
    this.wanted = this.wanted.filter((j) => j.key !== run.job.key);
    this.running = undefined;
    this.pump();
  }

  private pump(): void {
    const next = this.wanted[0];
    if (this.running !== undefined || next === undefined) return;
    const run: Run = { job: next, controller: new AbortController() };
    this.running = run;
    void this.attempt(run, RETRIES);
  }

  /** Fetches with one retry; the callbacks run outside the try, once, and never throw out. */
  private async attempt(run: Run, retriesLeft: number): Promise<void> {
    let result: R;
    try {
      result = await this.deps.fetch(run.job, run.controller.signal);
    } catch (error) {
      if (!this.current(run) || this.isAbort(error) || run.controller.signal.aborted) return;
      if (retriesLeft > 0) return this.attempt(run, retriesLeft - 1);
      this.settle(run, () => {
        this.deps.onFailed(run.job, asError(error));
      });
      return;
    }
    if (!this.current(run)) return;
    this.settle(run, () => {
      this.deliver(run.job, result);
    });
  }

  /** A throwing onReady (say, an append) is reported once as a failure, never retried. */
  private deliver(job: DraftJob, result: R): void {
    try {
      this.deps.onReady(job, result);
    } catch (error) {
      this.deps.onFailed(job, asError(error));
    }
  }

  /** Runs the callback, then moves on to the next job whatever it did. */
  private settle(run: Run, callback: () => void): void {
    try {
      callback();
    } catch {
      // A broken failure handler must not stall the queue or leak an unhandled rejection.
    } finally {
      this.finish(run);
    }
  }
}

export function createDraftScheduler<R>(deps: SchedulerDeps<R>): DraftScheduler {
  return new Scheduler(deps);
}
