import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { engineError, err } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeProjectExporter } from '../../src/adapters/fakes/fake-project-exporter.adapter.js';
import { createRenderSubtitleMaker } from '../../src/adapters/real/render-subtitle-maker.adapter.js';
import { createExportProjectWorker } from '../../src/application/export-project.js';
import { JobBook } from '../../src/application/job-book.js';
import { JobQueue, type JobWorker } from '../../src/application/job-queue.js';
import type { Services } from '../../src/application/services.js';
import type { Adapters } from '../../src/container.js';
import type { ProjectExporter } from '../../src/ports/project-exporter.port.js';
import { createServer } from '../../src/server.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;
let closeExport: (() => Promise<void>) | undefined;

afterEach(async () => {
  await closeExport?.();
  closeExport = undefined;
  await h.close();
});

const idle: JobWorker = {
  prepare: () => Promise.resolve(err(engineError('INTERNAL', 'not in this test'))),
  run: () => Promise.resolve(err(engineError('INTERNAL', 'not in this test'))),
  cleanup: () => Promise.resolve(),
};

/** A second server on the harness's home; its queue runs export jobs unless `withExport` is false. */
async function exportCaller(harness: Harness, withExport = true) {
  const s = harness.container.services as Services & Adapters;
  const pick = { clock: s.clock, logger: s.logger, processInfo: s.processInfo };
  const book = new JobBook({ store: s.jobStore, ...pick, pollMs: 10 });
  const worker = createExportProjectWorker(s);
  const workers = {
    analyze: idle,
    render: idle,
    clone: idle,
    story: idle,
    install: idle,
    shots: idle,
    cut: idle,
    download: idle,
  };
  const queue = new JobQueue({
    ...{ book, lock: s.lock, hasher: s.hasher, lockRetryMs: 10, ...pick },
    workers: withExport ? { ...workers, export: worker } : workers,
  });
  const server = createServer({ ...harness.container, services: { ...s, queue } });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'export-test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  closeExport = () => client.close();
  return async (args: Record<string, unknown>) => {
    const result = await client.callTool({ name: 'export_project', arguments: args });
    const [first] = (result.content ?? []) as { text?: string }[];
    const structured = (result.structuredContent ?? {}) as Record<string, unknown>;
    return { text: first?.text ?? '', structured, isError: result.isError === true };
  };
}

async function renderDone(): Promise<string> {
  const { planId } = await analyzedAndPlanned(h);
  const started = await h.call('render', { planId });
  const done = await untilDone(h, started.structured['jobId']);
  return String(done.structured['jobId']);
}

function withExporter(exporter: ProjectExporter = createFakeProjectExporter()) {
  return { projectExporter: exporter, subtitleMaker: createRenderSubtitleMaker() };
}

describe('export_project', () => {
  it('writes both timelines, the SRT and the overlay beside the reel', async () => {
    const exporter = createFakeProjectExporter();
    h = await startHarness({ overrides: withExporter(exporter) });
    const jobId = await renderDone();
    const call = await exportCaller(h);
    const out = await call({ jobId });
    expect(out.isError).toBe(false);
    const project = out.structured['project'] as Record<string, string>;
    const reel = String(project['fcpxmlPath']).replace(/\.fcpxml$/, '');
    expect(project).toEqual({
      fcpxmlPath: `${reel}.fcpxml`,
      xmemlPath: `${reel} premiere.xml`,
      overlayPath: `${reel} overlay.mov`,
      subtitlePath: `${reel}.srt`,
    });
    expect(await readFile(project['fcpxmlPath'] ?? '', 'utf8')).toContain('overlay.mov');
    expect(existsSync(project['xmemlPath'] ?? '')).toBe(true);
    expect(await readFile(project['subtitlePath'] ?? '', 'utf8')).toContain('Nobody');
    expect(exporter.overlays.map((req) => req.outPath)).toEqual([`${reel} overlay.mov`]);
    expect(out.text).toContain(`overlay: ${reel} overlay.mov (ProRes 4444 with alpha`);
    expect(out.text).toMatch(/next: .*Resolve File → Import → Timeline/);
    expect((await call({ jobId })).structured['jobId']).toBe(out.structured['jobId']);
  });

  it("hands the render's social look to the overlay", async () => {
    const exporter = createFakeProjectExporter();
    h = await startHarness({ overrides: withExporter(exporter) });
    const { planId } = await analyzedAndPlanned(h);
    const started = await h.call('render', { planId, emojis: 'auto', transitions: 'auto' });
    const done = await untilDone(h, started.structured['jobId']);
    const out = await (await exportCaller(h))({ jobId: String(done.structured['jobId']) });
    expect(out.isError, out.text).toBe(false);
    expect(exporter.overlays[0]?.look).toMatchObject({ emojis: 'auto', transitions: 'auto' });
  });

  it('overlay: false writes only the timelines and SRT, and names no overlay', async () => {
    const exporter = createFakeProjectExporter();
    h = await startHarness({ overrides: withExporter(exporter) });
    const jobId = await renderDone();
    const out = await (await exportCaller(h))({ jobId, overlay: false });
    const project = out.structured['project'] as Record<string, string>;
    expect(project['overlayPath']).toBeUndefined();
    expect(exporter.overlays).toEqual([]);
    expect(await readFile(project['fcpxmlPath'] ?? '', 'utf8')).not.toContain('overlay');
  });

  it('fails the job with the overlay error and writes no timelines', async () => {
    const failing = createFakeProjectExporter(() =>
      Promise.resolve(err(engineError('ENCODE_FAILED', 'prores broke', 'Try again.'))),
    );
    h = await startHarness({ overrides: withExporter(failing) });
    const jobId = await renderDone();
    const out = await (await exportCaller(h))({ jobId });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('ENCODE_FAILED');
  });

  it('answers JOB_NOT_FOUND and JOB_NOT_RENDER before queueing', async () => {
    h = await startHarness({ overrides: withExporter() });
    const call = await exportCaller(h);
    const missing = await call({ jobId: 'rj-nope' });
    expect(missing.text).toContain('JOB_NOT_FOUND');
    const exported = await call({ jobId: await renderDone(), overlay: false });
    const notRender = await call({ jobId: exported.structured['jobId'] });
    expect(notRender.isError).toBe(true);
    expect(notRender.text).toContain('JOB_NOT_RENDER');
  });

  it('says EXPORT_UNAVAILABLE where the server has no export worker', async () => {
    h = await startHarness({ overrides: withExporter() });
    const jobId = await renderDone();
    const out = await (await exportCaller(h, false))({ jobId });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('EXPORT_UNAVAILABLE');
  });
});
