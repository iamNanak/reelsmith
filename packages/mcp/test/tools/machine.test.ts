import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import type { Job } from '../../src/domain/job.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

const DEAD_PID = 999_999;
/** Every pid is alive except DEAD_PID; avoids depending on which pids exist on this machine. */
const processInfo = { pid: process.pid, isAlive: (pid: number) => pid !== DEAD_PID };
const clock = createSystemClock();
const open: Harness[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((h) => h.close()));
});

async function tempHome(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), 'reelsmith-machine-')));
}

function orphan(home: string): Job {
  const at = '2026-12-07T00:00:00.000Z';
  return {
    id: 'rj-0123456789ab',
    kind: 'render',
    key: 'pl-0123456789abcdef',
    state: 'running',
    stage: 'encode',
    percent: 40,
    ownerPid: DEAD_PID,
    createdAt: at,
    updatedAt: at,
    input: { planId: 'pl-0123456789abcdef' },
    outputPath: join(home, 'take1.mp4'),
  };
}

describe('server restart mid-render', () => {
  it('fails the job with SERVER_RESTARTED and removes the partial file', async () => {
    const home = await tempHome();
    const job = orphan(home);
    const h = await startHarness({
      home,
      overrides: { processInfo },
      beforeStart: async () => {
        await mkdir(join(home, '.work', 'jobs'), { recursive: true });
        await writeFile(join(home, '.work', 'jobs', `${job.id}.json`), JSON.stringify(job));
        await writeFile(join(home, 'take1.mp4.part'), 'half a video');
      },
    });
    open.push(h);
    const status = await h.call('job_status', { jobId: job.id });
    expect(status.isError).toBe(true);
    expect(status.structured).toMatchObject({
      state: 'failed',
      error: { code: 'SERVER_RESTARTED' },
    });
    expect(existsSync(join(home, 'take1.mp4.part'))).toBe(false);
    await rm(home, { recursive: true, force: true });
  });

  it('starts a fresh job for the same plan after a restart failure', async () => {
    const h = await startHarness({ overrides: { processInfo } });
    open.push(h);
    const { planId } = await analyzedAndPlanned(h);
    const dead = { ...orphan(h.home), key: planId, input: { planId } };
    await writeFile(join(h.home, '.work', 'jobs', `${dead.id}.json`), JSON.stringify(dead));
    const result = await h.call('render', { planId });
    expect(result.structured['state']).toBe('succeeded');
    expect(result.structured['jobId']).not.toBe(dead.id);
  });
});

describe('two hosts on one machine', () => {
  it('never runs two renders at once and both finish', async () => {
    const home = await tempHome();
    let active = 0;
    let maxActive = 0;
    const onActive = (on: boolean): void => {
      active += on ? 1 : -1;
      maxActive = Math.max(maxActive, active);
    };
    const renderer = (): ReturnType<typeof createFakeReelRenderer> =>
      createFakeReelRenderer({ clock, stepMs: 10, steps: 10, onActive });
    // Two host apps are two processes: give each simulated server its own pid.
    const pidOf = (pid: number) => ({ pid, isAlive: () => true });
    const a = await startHarness({
      home,
      waitMs: 10,
      overrides: { renderer: renderer(), processInfo: pidOf(70_001) },
    });
    const b = await startHarness({
      home,
      waitMs: 10,
      overrides: { renderer: renderer(), processInfo: pidOf(70_002) },
    });
    open.push(a, b);
    const planA = await analyzedAndPlanned(a);
    const planB = await analyzedAndPlanned(b);
    const [jobA, jobB] = await Promise.all([
      a.call('render', { planId: planA.planId }),
      b.call('render', { planId: planB.planId }),
    ]);
    const [doneA, doneB] = await Promise.all([
      untilDone(a, jobA.structured['jobId']),
      untilDone(b, jobB.structured['jobId']),
    ]);
    expect(maxActive).toBe(1);
    if (doneA.structured['state'] !== 'succeeded' || doneB.structured['state'] !== 'succeeded') {
      throw new Error(`${doneA.text}\n${doneB.text}`);
    }
    expect([doneA.structured['state'], doneB.structured['state']]).toEqual([
      'succeeded',
      'succeeded',
    ]);
    expect(doneA.structured['outputPath']).not.toBe(doneB.structured['outputPath']);
    // Each server can see the other's job.
    const seen = await a.call('job_status', { jobId: jobB.structured['jobId'], waitMs: 0 });
    expect(seen.structured['state']).toBe('succeeded');
    await rm(home, { recursive: true, force: true });
  });

  it('takes over a stale lock left by a dead process', async () => {
    const h = await startHarness({ overrides: { processInfo } });
    open.push(h);
    const lock = { pid: DEAD_PID, token: 'old', since: '2026-12-01T00:00:00.000Z' };
    await writeFile(join(h.home, '.work', 'engine.lock'), JSON.stringify(lock));
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('render', { planId });
    expect(result.structured['state']).toBe('succeeded');
    // The job reports success a moment before the worker releases the lock.
    await expect.poll(() => existsSync(join(h.home, '.work', 'engine.lock'))).toBe(false);
  });
});
