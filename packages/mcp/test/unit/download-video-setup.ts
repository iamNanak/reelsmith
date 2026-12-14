import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineError, err, type EngineError } from '@reelsmith/schema';
import { createFsSourceStore } from '../../src/adapters/fs-source-store.adapter.js';
import {
  createFakeVideoFetcher,
  type FakeVideoFetcherOptions,
} from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';
import { createFileEngineLock } from '../../src/adapters/file-engine-lock.adapter.js';
import { createFsJobStore } from '../../src/adapters/fs-job-store.adapter.js';
import {
  createNodeHasher,
  createNodeProcessInfo,
  createSystemClock,
} from '../../src/adapters/system.adapter.js';
import type { submitDownload } from '../../src/application/download-video.js';
import { createDownloadWorker } from '../../src/application/download-video-worker.js';
import { JobBook } from '../../src/application/job-book.js';
import { JobQueue, type JobWorker } from '../../src/application/job-queue.js';
import type { Job } from '../../src/domain/job.js';
import type { ClipInspector } from '../../src/ports/clip-inspector.port.js';
import type { SourceStore } from '../../src/ports/source-store.port.js';
import type { VideoFetcher } from '../../src/ports/video-fetcher.port.js';

export const GIB = 1024 ** 3;
export const URL = 'https://youtu.be/dY7Gt90_O98';
const idle: JobWorker = {
  prepare: () => Promise.resolve({ ok: true, value: [] }),
  run: () => Promise.resolve(err(engineError('INTERNAL', 'unused'))),
  cleanup: () => Promise.resolve(),
};

const homes: string[] = [];

export async function cleanupHomes(): Promise<void> {
  await Promise.all(homes.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
}

export interface Setup {
  readonly home: string;
  readonly queue: JobQueue;
  readonly deps: Parameters<typeof submitDownload>[0];
  readonly fetcher: VideoFetcher;
  tempFolders(): Promise<string[]>;
  sources(): Promise<string[]>;
}

export interface SetupOptions {
  readonly fetcher?: FakeVideoFetcherOptions;
  readonly freeBytes?: number;
  readonly inspector?: ClipInspector;
  readonly fetcherOverride?: VideoFetcher;
  /** Wraps the real store, e.g. to make removeTemp throw like a locked file on Windows. */
  readonly wrapStore?: (store: SourceStore) => SourceStore;
}

function queueFor(dir: string, worker: JobWorker): JobQueue {
  const clock = createSystemClock();
  const processInfo = createNodeProcessInfo();
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const store = createFsJobStore(join(dir, '.work', 'jobs'));
  const book = new JobBook({ store, clock, logger, processInfo, pollMs: 5 });
  const lock = createFileEngineLock(join(dir, '.work', 'engine.lock'), processInfo);
  const workers = {
    ...{ analyze: idle, render: idle, clone: idle, story: idle, install: idle },
    ...{ shots: idle, cut: idle, download: worker },
  };
  const hasher = createNodeHasher();
  return new JobQueue({ book, clock, logger, processInfo, hasher, lock, lockRetryMs: 5, workers });
}

export async function setup(options: SetupOptions = {}): Promise<Setup> {
  const dir = await mkdtemp(join(tmpdir(), 'reelsmith-dl-'));
  homes.push(dir);
  const fetcher = options.fetcherOverride ?? createFakeVideoFetcher(options.fetcher);
  const real = createFsSourceStore(dir);
  const store = options.wrapStore?.(real) ?? real;
  const inspector = options.inspector ?? fakeLength(343_000);
  const worker = createDownloadWorker({ fetcher, store, inspector, clock: createSystemClock() });
  const queue = queueFor(dir, worker);
  const files = { freeBytes: () => Promise.resolve(options.freeBytes ?? 100 * GIB) };
  return {
    home: dir,
    queue,
    fetcher,
    deps: { fetcher, store, files, queue },
    tempFolders: () => readdir(join(dir, '.work', 'downloads')).catch(() => []),
    sources: () => readdir(join(dir, 'sources', 'youtube')).catch(() => []),
  };
}

export function fakeLength(durationMs: number): ClipInspector {
  return {
    inspect: () =>
      Promise.resolve({ ok: true, value: { durationMs, width: 1, height: 1, startMs: 0 } }),
  };
}

export async function finished(s: Setup, job: Job | undefined): Promise<Job> {
  if (job === undefined) throw new Error('no job');
  const done = await s.queue.waitFor(job.id, { waitMs: 5000 });
  if (done === undefined) throw new Error('job vanished');
  return done;
}

export function codeOf(result: { ok: boolean; error?: EngineError }): string | undefined {
  return result.ok ? undefined : result.error?.code;
}
