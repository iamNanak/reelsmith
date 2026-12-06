import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Job } from '../domain/job.js';
import type { JobStore } from '../ports/job-store.port.js';
import { readJson, writeFileAtomic } from './fs-atomic.js';

const SAFE_ID = /^[a-z0-9-]{1,64}$/;

/** One atomic JSON file per job: `<home>/.work/jobs/<jobId>.json`. */
export function createFsJobStore(jobsDir: string): JobStore {
  const file = (id: string): string => join(jobsDir, `${id}.json`);
  const load = async (id: string): Promise<Job | undefined> => {
    if (!SAFE_ID.test(id)) {
      return undefined;
    }
    const raw = await readJson(file(id));
    return isJob(raw) ? raw : undefined;
  };
  return {
    save: (job) => writeFileAtomic(file(job.id), JSON.stringify(job, null, 2)),
    load,
    list: async () => {
      const names = await readdir(jobsDir).catch(() => [] as string[]);
      const ids = names
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length));
      const jobs = await Promise.all(ids.map(load));
      return jobs.filter((job): job is Job => job !== undefined);
    },
  };
}

/** Light shape check; job files are only written by this package. */
function isJob(value: unknown): value is Job {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const job = value as Partial<Job>;
  return (
    typeof job.id === 'string' &&
    typeof job.key === 'string' &&
    typeof job.state === 'string' &&
    typeof job.ownerPid === 'number'
  );
}
