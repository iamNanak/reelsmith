import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  isReusable,
  isTerminal,
  jobIdFor,
  type Job,
  type JobInput,
  type JobKind,
  type JobResult,
} from '../domain/job.js';
import { stackOf } from '../domain/error-stack.js';
import type { ProgressFn } from '../ports/clip-analyzer.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { EngineLock, LockHandle, ProcessInfo } from '../ports/job-store.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { Hasher } from '../ports/work-store.port.js';
import type { JobBook, WaitOptions } from './job-book.js';

/** The heavy work behind one kind of job. */
export interface JobWorker {
  /** Runs inside the engine lock, before the job starts; returns the output paths, if any. */
  prepare(job: Job): Promise<Result<readonly string[], EngineError>>;
  run(
    job: Job,
    ctx: { signal: AbortSignal; onProgress: ProgressFn },
  ): Promise<Result<JobResult, EngineError>>;
  /** Removes partial output after a failure, a cancel or a server restart. */
  cleanup(job: Job): Promise<void>;
}

export interface JobQueueDeps {
  readonly book: JobBook;
  readonly lock: EngineLock;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly hasher: Hasher;
  readonly processInfo: ProcessInfo;
  /** A worker per kind; `export` and `download` may be missing (that build answers with WORKER_MISSING). */
  readonly workers: Readonly<Record<Exclude<JobKind, OptionalJobKind>, JobWorker>> &
    Readonly<Partial<Record<OptionalJobKind, JobWorker>>>;
  /** How often to retry the machine lock while another process holds it. */
  readonly lockRetryMs?: number;
}

/** Kinds a composition root may leave out: their tools say so instead of queueing. */
type OptionalJobKind = 'export' | 'download';

/** Fails every job of a kind the composition root gave no worker. */
function missingWorker(kind: JobKind): JobWorker {
  const error = engineError(
    'WORKER_MISSING',
    `This Reelsmith server cannot run ${kind} jobs.`,
    'Update Reelsmith, or restart the server.',
  );
  return {
    prepare: () => Promise.resolve(err(error)),
    run: () => Promise.resolve(err(error)),
    cleanup: () => Promise.resolve(),
  };
}

export interface SubmitRequest {
  readonly kind: JobKind;
  readonly key: string;
  readonly input: JobInput;
  /** Run again even when the same work already succeeded or is running. */
  readonly force?: boolean;
}

/**
 * FIFO queue with one worker. Heavy work also holds a machine-wide lock, so two host apps
 * never render at the same time. Submitting the same key again returns the same job.
 */
export class JobQueue {
  private readonly waiting: string[] = [];
  private readonly controllers = new Map<string, AbortController>();
  private current: string | undefined;
  private submitting: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: JobQueueDeps) {
    deps.book.onOrphan = (job) => this.worker(job.kind).cleanup(job);
  }

  /** Whether this server has a worker for `kind` (an optional kind may have none). */
  canRun(kind: JobKind): boolean {
    return this.deps.workers[kind] !== undefined;
  }

  private worker(kind: JobKind): JobWorker {
    return this.deps.workers[kind] ?? missingWorker(kind);
  }

  /** Serialised, so two quick calls with the same key cannot create two jobs. */
  submit(req: SubmitRequest): Promise<Job> {
    const next = this.submitting.then(() => this.submitNow(req));
    this.submitting = next.catch(() => undefined);
    return next;
  }

  get(jobId: string): Promise<Job | undefined> {
    return this.deps.book.get(jobId);
  }

  findReusable(key: string): Promise<Job | undefined> {
    return this.deps.book.findReusable(key);
  }

  waitFor(jobId: string, opts: WaitOptions): Promise<Job | undefined> {
    return this.deps.book.waitFor(jobId, opts);
  }

  /** How many jobs run before this one in this server; undefined when it is not waiting here. */
  jobsAhead(jobId: string): number | undefined {
    const index = this.waiting.indexOf(jobId);
    if (index < 0) {
      return undefined;
    }
    return index + (this.current === undefined ? 0 : 1);
  }

  /** Cancels a queued job at once, or aborts a running one (its processes are stopped). */
  async cancel(jobId: string): Promise<Result<Job, EngineError>> {
    const index = this.waiting.indexOf(jobId);
    if (index >= 0) {
      this.waiting.splice(index, 1);
      const job = await this.deps.book.apply(jobId, { type: 'cancel' });
      return job === undefined ? err(notFound(jobId)) : ok(job);
    }
    this.controllers.get(jobId)?.abort();
    const job = await this.deps.book.get(jobId);
    if (job === undefined) {
      return err(notFound(jobId));
    }
    if (!isTerminal(job.state) && !this.deps.book.isOwned(jobId)) {
      return err(
        engineError(
          'JOB_NOT_OWNED',
          `Job ${jobId} is running in another Reelsmith server (process ${String(job.ownerPid)}).`,
          'Cancel it from the app that started it, or wait for it to finish.',
        ),
      );
    }
    return ok(job);
  }

  /** On start-up: fail jobs whose server died and remove their partial output. */
  async recover(): Promise<Job[]> {
    const failed = await this.deps.book.recoverOrphans();
    if (failed.length > 0) {
      this.deps.logger.warn('recovered jobs from a stopped server', {
        jobIds: failed.map((j) => j.id),
      });
    }
    return failed;
  }

  private async submitNow(req: SubmitRequest): Promise<Job> {
    const { book, hasher, clock, processInfo } = this.deps;
    const previous = await book.withKey(req.key);
    const reusable = previous.filter(isReusable).at(-1);
    if (reusable !== undefined && req.force !== true) {
      return reusable;
    }
    const now = clock.isoNow();
    const job: Job = {
      id: jobIdFor(req.kind, hasher.sha256Hex(req.key), previous.length + 1),
      kind: req.kind,
      key: req.key,
      state: 'queued',
      stage: 'queued',
      percent: 0,
      ownerPid: processInfo.pid,
      createdAt: now,
      updatedAt: now,
      input: req.input,
    };
    await book.add(job);
    this.waiting.push(job.id);
    void this.pump();
    return job;
  }

  private async pump(): Promise<void> {
    if (this.current !== undefined) {
      return;
    }
    for (let id = this.waiting.shift(); id !== undefined; id = this.waiting.shift()) {
      this.current = id;
      try {
        await this.runOne(id);
      } catch (error) {
        this.deps.logger.error('job crashed', { jobId: id, error: stackOf(error) });
        await this.deps.book.apply(id, { type: 'fail', error: internalError(error) });
      } finally {
        this.controllers.delete(id);
        this.current = undefined;
      }
    }
  }

  private async runOne(jobId: string): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(jobId, controller);
    const handle = await this.acquireLock(jobId, controller.signal);
    if (handle === undefined) {
      await this.deps.book.apply(jobId, { type: 'cancel' });
      return;
    }
    try {
      await this.runLocked(jobId, controller.signal);
    } finally {
      await handle.release();
    }
  }

  private async runLocked(jobId: string, signal: AbortSignal): Promise<void> {
    const { book } = this.deps;
    const queued = await book.get(jobId);
    if (queued === undefined) {
      return;
    }
    const worker = this.worker(queued.kind);
    const prepared = await worker.prepare(queued);
    if (!prepared.ok) {
      await book.apply(jobId, { type: 'fail', error: prepared.error });
      return;
    }
    const running = await book.apply(jobId, { type: 'start', outputPaths: prepared.value });
    if (running === undefined) {
      return;
    }
    const onProgress: ProgressFn = (p) =>
      void book.apply(jobId, { type: 'progress', stage: p.stage, percent: p.percent });
    const result = await worker.run(running, { signal, onProgress });
    await this.finish({ job: running, result, signal });
  }

  private async finish(req: {
    job: Job;
    result: Result<JobResult, EngineError>;
    signal: AbortSignal;
  }): Promise<void> {
    const { book, logger } = this.deps;
    const { job, result, signal } = req;
    if (result.ok && !signal.aborted) {
      await book.apply(job.id, { type: 'succeed', result: result.value });
      logger.info('job succeeded', { jobId: job.id, kind: job.kind });
      return;
    }
    await this.worker(job.kind).cleanup(job);
    if (signal.aborted) {
      await book.apply(job.id, { type: 'cancel' });
      logger.info('job cancelled', { jobId: job.id });
      return;
    }
    const error = result.ok ? internalError('no result') : result.error;
    await book.apply(job.id, { type: 'fail', error });
    logger.warn('job failed', { jobId: job.id, code: error.code, message: error.message });
  }

  private async acquireLock(jobId: string, signal: AbortSignal): Promise<LockHandle | undefined> {
    let logged = false;
    while (!signal.aborted) {
      const handle = await this.deps.lock.tryAcquire();
      if (handle !== undefined) {
        return handle;
      }
      if (!logged) {
        this.deps.logger.info('waiting for the engine lock held by another Reelsmith server', {
          jobId,
        });
        logged = true;
      }
      await this.deps.clock.delay(this.deps.lockRetryMs ?? 250, signal);
    }
    return undefined;
  }
}

function notFound(jobId: string): EngineError {
  return engineError(
    'JOB_NOT_FOUND',
    `There is no job "${jobId}".`,
    'Use the jobId returned by render or analyze.',
  );
}

function internalError(cause: unknown): EngineError {
  return engineError(
    'INTERNAL',
    `Unexpected failure: ${String(cause)}`,
    'This is a bug; the server log has details.',
  );
}
