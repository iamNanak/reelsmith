import { describe, expect, it } from 'vitest';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { JobBook } from '../../src/application/job-book.js';
import type { Job } from '../../src/domain/job.js';
import type { JobStore } from '../../src/ports/job-store.port.js';
import type { Logger } from '../../src/ports/logger.port.js';

const at = '2026-12-07T00:00:00.000Z';
const queued: Job = {
  id: 'rj-0123456789ab',
  kind: 'render',
  key: 'pl-0123456789abcdef',
  state: 'queued',
  stage: 'queued',
  percent: 0,
  ownerPid: 70_001,
  createdAt: at,
  updatedAt: at,
  input: { planId: 'pl-0123456789abcdef' },
};

const quiet: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

interface GatedStore {
  readonly store: JobStore;
  /** From now on, saves wait until `release` is called. */
  hold(): void;
  release(): void;
}

/** A shared store (the jobs folder) whose saves can be held back, like a slow disk. */
function gatedStore(): GatedStore {
  const disk = new Map<string, Job>();
  let gate: Promise<void> = Promise.resolve();
  let open: () => void = () => undefined;
  return {
    store: {
      save: async (job) => {
        await gate;
        disk.set(job.id, job);
      },
      load: (id) => Promise.resolve(disk.get(id)),
      list: () => Promise.resolve([...disk.values()]),
    },
    hold: () => {
      gate = new Promise((resolve) => (open = resolve));
    },
    release: () => {
      open();
    },
  };
}

describe('JobBook', () => {
  it('never reports a state another server cannot read yet', async () => {
    const shared = gatedStore();
    const deps = { store: shared.store, clock: createSystemClock(), logger: quiet };
    const mine = new JobBook({ ...deps, processInfo: { pid: 70_001, isAlive: () => true } });
    const other = new JobBook({ ...deps, processInfo: { pid: 70_002, isAlive: () => true } });
    await mine.add(queued);
    await mine.apply(queued.id, { type: 'start' });

    shared.hold();
    const finishing = mine.apply(queued.id, { type: 'succeed', result: {} });
    // The save is still in flight: this server must not claim success before it is on disk.
    const seenHere = await mine.get(queued.id);
    const seenThere = await other.get(queued.id);
    expect(seenHere?.state).toBe(seenThere?.state);

    shared.release();
    await finishing;
    expect((await mine.get(queued.id))?.state).toBe('succeeded');
    expect((await other.get(queued.id))?.state).toBe('succeeded');
  });

  it('still reports the final state when the save fails', async () => {
    let failSaves = false;
    const store: JobStore = {
      save: () => (failSaves ? Promise.reject(new Error('disk full')) : Promise.resolve()),
      load: () => Promise.resolve(undefined),
      list: () => Promise.resolve([]),
    };
    const book = new JobBook({
      store,
      clock: createSystemClock(),
      logger: quiet,
      processInfo: { pid: 70_001, isAlive: () => true },
    });
    await book.add(queued);
    await book.apply(queued.id, { type: 'start' });
    failSaves = true;
    await book.apply(queued.id, { type: 'succeed', result: {} });
    expect((await book.get(queued.id))?.state).toBe('succeeded');
  });
});
