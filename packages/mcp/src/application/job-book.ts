import { engineError, type EngineError } from '@reelsmith/schema';
import { applyJobEvent, isReusable, isTerminal, type Job, type JobEvent } from '../domain/job.js';
import type { Clock } from '../ports/clock.port.js';
import type { JobStore, ProcessInfo } from '../ports/job-store.port.js';
import type { Logger } from '../ports/logger.port.js';

export interface JobBookDeps {
  readonly store: JobStore;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly processInfo: ProcessInfo;
  /** How often a waiter re-reads jobs run by another server process. */
  readonly pollMs?: number;
}

const SERVER_RESTARTED: EngineError = engineError(
  'SERVER_RESTARTED',
  'The Reelsmith server that ran this job stopped before it finished; its partial output was removed.',
  'Call the same tool again (render with the same planId, or analyze with the same clip) to start over.',
);

/**
 * The record of every job: the live ones this process owns (in memory, saved on each change)
 * and the rest (read from the shared store). It also wakes anyone waiting on a job.
 */
export class JobBook {
  /** Working state of the jobs this process runs; events are applied to it. */
  private readonly owned = new Map<string, Job>();
  /**
   * The state of each owned job after its latest save attempt: what tools report. (A brand-new
   * job not saved yet falls back to `owned`, so a second call for the same work finds it.)
   */
  private readonly published = new Map<string, Job>();
  private readonly waiters = new Set<() => void>();
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly deps: JobBookDeps) {}

  async add(job: Job): Promise<void> {
    this.owned.set(job.id, job);
    await this.persist(job);
  }

  /** Applies a state-machine event to an owned job, saves it and wakes waiters. */
  async apply(jobId: string, event: JobEvent): Promise<Job | undefined> {
    const job = this.owned.get(jobId);
    if (job === undefined) {
      return undefined;
    }
    const next = applyJobEvent(job, event, this.deps.clock.isoNow());
    if (!next.ok) {
      this.deps.logger.warn('job event ignored', { jobId, event: event.type, reason: next.error });
      return job;
    }
    this.owned.set(jobId, next.value);
    // Save before waking waiters: whatever a tool reports is already visible to other servers.
    await this.persist(next.value);
    this.wake();
    return next.value;
  }

  /**
   * The job, wherever it lives; a foreign job whose server died is failed on sight. For an owned
   * job this is the last SAVED state, so this server never reports a state that another server
   * reading the store cannot see yet.
   */
  async get(jobId: string): Promise<Job | undefined> {
    const mine = this.published.get(jobId) ?? this.owned.get(jobId);
    if (mine !== undefined) {
      return mine;
    }
    const stored = await this.deps.store.load(jobId);
    return stored === undefined ? undefined : this.failIfOrphaned(stored);
  }

  isOwned(jobId: string): boolean {
    return this.owned.has(jobId);
  }

  /** Every job with this key, newest attempt last. */
  async withKey(key: string): Promise<Job[]> {
    const all = await this.deps.store.list();
    const matching = all.filter((job) => job.key === key);
    const checked = await Promise.all(matching.map((job) => this.get(job.id)));
    return checked
      .filter((job): job is Job => job !== undefined)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async findReusable(key: string): Promise<Job | undefined> {
    return (await this.withKey(key)).filter(isReusable).at(-1);
  }

  /** Fails every unfinished job whose server is gone. Returns the jobs it failed. */
  async recoverOrphans(): Promise<Job[]> {
    const all = await this.deps.store.list();
    const results = await Promise.all(all.map((job) => this.failIfOrphaned(job)));
    return results.filter((job, i) => job !== all[i]);
  }

  /** Long-poll: resolves when the job ends, `waitMs` passes, or `signal` aborts. */
  async waitFor(jobId: string, opts: WaitOptions): Promise<Job | undefined> {
    const { clock } = this.deps;
    const deadline = clock.now() + opts.waitMs;
    let job = await this.get(jobId);
    while (job !== undefined && !isTerminal(job.state) && clock.now() < deadline) {
      if (opts.signal?.aborted === true) {
        break;
      }
      await this.nextChange(Math.min(this.deps.pollMs ?? 500, deadline - clock.now()), opts.signal);
      job = await this.get(jobId);
      if (job !== undefined) {
        opts.onUpdate?.(job);
      }
    }
    return job;
  }

  private nextChange(ms: number, signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        this.waiters.delete(done);
        resolve();
      };
      this.waiters.add(done);
      void this.deps.clock.delay(ms, signal).then(done);
    });
  }

  private wake(): void {
    for (const waiter of [...this.waiters]) {
      waiter();
    }
  }

  private async failIfOrphaned(job: Job): Promise<Job> {
    if (isTerminal(job.state) || this.owned.has(job.id) || this.ownerAlive(job)) {
      return job;
    }
    const failed = applyJobEvent(
      job,
      { type: 'fail', error: SERVER_RESTARTED },
      this.deps.clock.isoNow(),
    );
    if (!failed.ok) {
      return job;
    }
    this.deps.logger.warn('job orphaned by a stopped server', {
      jobId: job.id,
      ownerPid: job.ownerPid,
    });
    await this.onOrphan?.(failed.value);
    await this.persist(failed.value);
    return failed.value;
  }

  /** Set by the queue: removes an orphaned job's partial output. */
  onOrphan: ((job: Job) => Promise<void>) | undefined;

  private ownerAlive(job: Job): boolean {
    const { processInfo } = this.deps;
    // Our own pid on a job we do not hold in memory means the pid was reused after a restart.
    return job.ownerPid !== processInfo.pid && processInfo.isAlive(job.ownerPid);
  }

  /** Saves run one at a time, so a late progress save never overwrites the final state. */
  private persist(job: Job): Promise<void> {
    const write = this.saving.then(() => this.deps.store.save(job));
    this.saving = write
      .catch((error: unknown) => {
        this.deps.logger.error('could not save job', { jobId: job.id, error: String(error) });
      })
      // Published even when the save failed, so a job never looks stuck to its own server.
      .then(() => {
        if (this.owned.has(job.id)) {
          this.published.set(job.id, job);
        }
      });
    return this.saving;
  }
}

export interface WaitOptions {
  readonly waitMs: number;
  readonly signal?: AbortSignal;
  readonly onUpdate?: (job: Job) => void;
}
