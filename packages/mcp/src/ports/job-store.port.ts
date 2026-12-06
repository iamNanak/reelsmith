import type { Job } from '../domain/job.js';

/** Durable job records, shared by every server process that uses the same REELSMITH_HOME. */
export interface JobStore {
  /** Atomic: a reader sees the old record or the new one, never half of one. */
  save(job: Job): Promise<void>;
  load(jobId: string): Promise<Job | undefined>;
  list(): Promise<Job[]>;
}

export interface LockHandle {
  release(): Promise<void>;
}

/**
 * Machine-wide lock so two host apps (two server processes) never run heavy jobs at once.
 * A lock whose owner process is gone is stale and is taken over.
 */
export interface EngineLock {
  /** The handle, or undefined when another live holder has the lock. */
  tryAcquire(): Promise<LockHandle | undefined>;
}

export interface ProcessInfo {
  /** This server's process id; recorded as the owner of the jobs it runs. */
  readonly pid: number;
  isAlive(pid: number): boolean;
}
