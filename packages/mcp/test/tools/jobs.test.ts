import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '@reelsmith/analyze';
import { engineError } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeReelRenderer } from '../../src/adapters/fakes/fake-reel-renderer.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createSystemClock } from '../../src/adapters/system.adapter.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;
const clock = createSystemClock();

/** 20 steps × stepMs: slow enough to observe a running job. */
function slowRenderer(stepMs = 25) {
  return createFakeReelRenderer({ clock, stepMs, steps: 20 });
}

afterEach(async () => {
  await h.close();
});

describe('render jobs', () => {
  it('returns the same job for the same planId', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const first = await h.call('render', { planId });
    const second = await h.call('render', { planId });
    expect(second.structured['jobId']).toBe(first.structured['jobId']);
    const forced = await h.call('render', { planId, force: true });
    expect(forced.structured['jobId']).toBe(`${String(first.structured['jobId'])}-2`);
    expect((await untilDone(h, forced.structured['jobId'])).structured['state']).toBe('succeeded');
  });

  it('queues a second render FIFO behind the first and says how many are ahead', async () => {
    h = await startHarness({ waitMs: 20, overrides: { renderer: slowRenderer() } });
    const a = await analyzedAndPlanned(h);
    const b = await analyzedAndPlanned(h);
    const first = await h.call('render', { planId: a.planId });
    expect(first.structured['state']).toMatch(/queued|running/);
    const second = await h.call('render', { planId: b.planId });
    expect(second.structured).toMatchObject({ state: 'queued', jobsAhead: 1 });
    expect(second.text).toContain('queued (1 ahead)');
    const duplicate = await h.call('render', { planId: b.planId });
    expect(duplicate.structured['jobId']).toBe(second.structured['jobId']);
    const done = await untilDone(h, second.structured['jobId']);
    expect(done.structured['state']).toBe('succeeded');
  });

  it('returns CLIP_CHANGED from render when the clip changed after plan_edit', async () => {
    h = await startHarness();
    const { planId, clipPath } = await analyzedAndPlanned(h);
    await writeFile(clipPath, 'edited in another app, now longer');
    const result = await h.call('render', { planId });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^CLIP_CHANGED/);
  });

  it('refuses to start with DISK_FULL when free space is under 3× clip + 1 GB', async () => {
    const files = { ...createNodeFileInspector(), freeBytes: () => Promise.resolve(1024) };
    h = await startHarness({ overrides: { files } });
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('render', { planId });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^DISK_FULL/);
  });

  it('cleans up the partial file when the disk fills mid-render', async () => {
    const failWith = engineError('DISK_FULL', 'ENOSPC: no space left on device');
    h = await startHarness({
      overrides: { renderer: createFakeReelRenderer({ clock, failWith }) },
    });
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('render', { planId });
    expect(result.isError).toBe(true);
    expect(result.structured).toMatchObject({ state: 'failed', error: { code: 'DISK_FULL' } });
    expect(existsSync(join(h.home, 'take1.mp4.part'))).toBe(false);
    expect(existsSync(`${join(h.home, String(result.text.match(/take-\d+/)?.[0]))}.mp4.part`)).toBe(
      false,
    );
  });

  it('returns JOB_NOT_FOUND for an unknown job', async () => {
    h = await startHarness();
    const result = await h.call('job_status', { jobId: 'rj-nope' });
    expect(result.text).toMatch(/^JOB_NOT_FOUND/);
  });
});

describe('cancellation', () => {
  it('keeps the job running when the host cancels the call', async () => {
    h = await startHarness({ overrides: { renderer: slowRenderer() } });
    const { planId } = await analyzedAndPlanned(h);
    const controller = new AbortController();
    const call = h.call('render', { planId }, { signal: controller.signal });
    setTimeout(() => {
      controller.abort();
    }, 60);
    await expect(call).rejects.toThrow();
    const jobs = await h.container.services.queue.findReusable(planId);
    expect(jobs?.state).toMatch(/queued|running/);
    const done = await h.call('job_status', { jobId: jobs?.id, waitMs: 5_000 });
    expect(done.structured['state']).toBe('succeeded');
  });

  it('aborts a running render with job_status cancel and removes the partial file', async () => {
    h = await startHarness({ waitMs: 50, overrides: { renderer: slowRenderer(50) } });
    const { planId } = await analyzedAndPlanned(h);
    const started = await h.call('render', { planId });
    expect(started.structured['state']).toBe('running');
    const jobId = started.structured['jobId'];
    const cancelled = await h.call('job_status', { jobId, cancel: true });
    expect(cancelled.structured['state']).toBe('cancelled');
    const job = await h.container.services.queue.get(String(jobId));
    expect(existsSync(`${String(job?.outputPath)}.part`)).toBe(false);
    expect(existsSync(String(job?.outputPath))).toBe(false);
  });

  it('cancels a queued render at once', async () => {
    h = await startHarness({ waitMs: 20, overrides: { renderer: slowRenderer() } });
    const a = await analyzedAndPlanned(h);
    const b = await analyzedAndPlanned(h);
    await h.call('render', { planId: a.planId });
    const queued = await h.call('render', { planId: b.planId });
    const cancelled = await h.call('job_status', {
      jobId: queued.structured['jobId'],
      cancel: true,
    });
    expect(cancelled.structured['state']).toBe('cancelled');
    const again = await h.call('render', { planId: b.planId });
    expect(again.structured['jobId']).not.toBe(queued.structured['jobId']);
  });
});

describe('progress notifications', () => {
  it('sends throttled progress when the host passes a progressToken', async () => {
    h = await startHarness({ overrides: { renderer: slowRenderer(120) } });
    const { planId } = await analyzedAndPlanned(h);
    const updates: number[] = [];
    const result = await h.call(
      'render',
      { planId },
      { onprogress: (p) => updates.push(p.progress) },
    );
    expect(result.structured['state']).toBe('succeeded');
    // 20 steps over ~2.4 s, at most one a second, plus the first and the final 100.
    expect(updates.length).toBeGreaterThanOrEqual(2);
    expect(updates.length).toBeLessThanOrEqual(5);
    expect(updates.at(-1)).toBe(100);
  });

  it('sends nothing without a progressToken', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    let notified = 0;
    h.client.setNotificationHandler(
      (await import('@modelcontextprotocol/sdk/types.js')).ProgressNotificationSchema,
      () => {
        notified += 1;
      },
    );
    await h.call('render', { planId });
    expect(notified).toBe(0);
  });
});

describe('analyze past the wait budget', () => {
  it('returns a jobId, then the analysis once done', async () => {
    h = await startHarness({ waitMs: 20, fakeStepMs: 40 });
    const clipPath = await h.clip('slow.mov');
    const first = await h.call('analyze', { clipPath });
    expect(first.structured).toMatchObject({ kind: 'analyze' });
    expect(first.structured['analysisId']).toBeUndefined();
    const done = await untilDone(h, first.structured['jobId']);
    expect(done.structured['analysisId']).toMatch(/^an-/);
    const again = await h.call('analyze', { clipPath });
    expect(again.structured['analysisId']).toBe(done.structured['analysisId']);
    expect(again.text).toContain('0:Nobody');
  });

  it('keys the job by the analyze pipeline version, so a new pipeline analyses each clip again', async () => {
    h = await startHarness();
    const clipPath = await h.clip('versioned.mov');
    await h.call('analyze', { clipPath });
    const facts = await createNodeFileInspector().inspect(clipPath);
    if (!facts.ok) throw new Error('no clip');
    const { realPath, sizeBytes, mtimeMs } = facts.value;
    const v = String(DEFAULT_SETTINGS.pipelineVersion);
    const key = `clip:v${v}:${realPath}:${String(sizeBytes)}:${String(mtimeMs)}:auto`;
    expect(await h.container.services.queue.findReusable(key)).toBeDefined();
  });
});
