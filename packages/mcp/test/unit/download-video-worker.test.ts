import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err } from '@reelsmith/schema';
import { createFakeVideoFetcher } from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';
import { submitDownload } from '../../src/application/download-video.js';
import type { VideoFetcher } from '../../src/ports/video-fetcher.port.js';
import type { ClipInspector } from '../../src/ports/clip-inspector.port.js';
import type { SourceStore } from '../../src/ports/source-store.port.js';
import { cleanupHomes, fakeLength, finished, setup, URL } from './download-video-setup.js';

afterEach(cleanupHomes);

describe('download worker', () => {
  it('saves the file and its sidecar, then removes the temp folder', async () => {
    const s = await setup();
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.state).toBe('succeeded');
    const path = join(s.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4');
    expect(done.result?.download).toMatchObject({
      path,
      videoId: 'dY7Gt90_O98',
      title: 'Test video',
      durationMs: 343_000,
      lowQuality: false,
    });
    const sidecar = JSON.parse(await readFile(`${path}.json`, 'utf8')) as Record<string, unknown>;
    expect(sidecar).toMatchObject({
      url: 'https://www.youtube.com/watch?v=dY7Gt90_O98',
      ytDlpVersion: 'fake',
    });
    expect(typeof sidecar['downloadedAt']).toBe('string');
    expect(await s.tempFolders()).toEqual([]);
  });

  it('names a part by its range and keeps lowQuality as a warning', async () => {
    const s = await setup({ fetcher: { noFfmpeg: true }, inspector: fakeLength(343_000) });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.result?.download?.lowQuality).toBe(true);
    expect(done.result?.warnings?.map((w) => w.code)).toEqual(['LINK_LOW_QUALITY']);
    const part = await setup({ inspector: fakeLength(20_000) });
    const ranged = await submitDownload(part.deps, { url: URL, from: '1:00', to: 80 });
    if (!ranged.ok) throw new Error('submit failed');
    const rangedDone = await finished(part, ranged.value.job);
    expect(rangedDone.state).toBe('succeeded');
    expect(await part.sources()).toContain('dY7Gt90_O98 60-80.mp4');
  });

  it('fails DOWNLOAD_INCOMPLETE when the file is shorter than the video, removing the temp folder', async () => {
    const s = await setup({ inspector: fakeLength(100_000) });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.state).toBe('failed');
    expect(done.error?.code).toBe('DOWNLOAD_INCOMPLETE');
    expect(done.error?.message).toBe('The download is shorter than the video.');
    expect(await s.sources()).toEqual([]);
    expect(await s.tempFolders()).toHaveLength(0);
  });

  it('keeps the temp folder when the download fails', async () => {
    const failure = engineError('DOWNLOAD_FAILED', 'boom');
    const s = await setup({ fetcher: { downloadError: failure } });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.state).toBe('failed');
    expect(done.error?.code).toBe('DOWNLOAD_FAILED');
    expect(await s.tempFolders()).toHaveLength(1);
  });

  it('never overwrites a different file with the same name', async () => {
    const s = await setup();
    await mkdir(join(s.home, 'sources', 'youtube'), { recursive: true });
    await writeFile(join(s.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4'), 'other');
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.error?.code).toBe('DOWNLOAD_FAILED');
    expect(done.error?.message).toBe('A file with that name already exists in sources.');
    expect(await readFile(join(s.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4'), 'utf8')).toBe(
      'other',
    );
  });

  it('cancel stops it, saves nothing and removes the temp folder', async () => {
    const base = createFakeVideoFetcher();
    const slow: VideoFetcher = {
      ...base,
      download: (req, opts) =>
        new Promise((resolve) => {
          opts?.onProgress?.({ stage: 'downloading', percent: 10 });
          void writeFile(join(req.folder, 'x.part'), 'half');
          opts?.signal?.addEventListener('abort', () => {
            resolve(err(engineError('ABORTED', 'The download was cancelled.')));
          });
        }),
    };
    const s = await setup({ fetcherOverride: slow });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok || submitted.value.job === undefined) throw new Error('submit failed');
    const { job } = submitted.value;
    for (let i = 0; i < 200 && (await s.queue.get(job.id))?.stage !== 'downloading'; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await s.queue.cancel(job.id);
    const done = await finished(s, job);
    expect(done.state).toBe('cancelled');
    expect(await s.sources()).toEqual([]);
    expect(await s.tempFolders()).toEqual([]);
  });

  it('cancel after the download but before saving saves nothing and removes the temp folder', async () => {
    const controller = { cancel: () => undefined as unknown };
    const inspector: ClipInspector = {
      inspect: async () => {
        controller.cancel();
        return fakeLength(343_000).inspect({ path: '', spanMs: 1000 });
      },
    };
    const s = await setup({ inspector });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok || submitted.value.job === undefined) throw new Error('submit failed');
    const { job } = submitted.value;
    controller.cancel = () => s.queue.cancel(job.id);
    const done = await finished(s, job);
    expect(done.state).toBe('cancelled');
    expect(await s.sources()).toEqual([]);
    expect(await s.tempFolders()).toEqual([]);
  });

  const lockedTemp = (store: SourceStore): SourceStore => ({
    ...store,
    removeTemp: () =>
      Promise.reject(Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })),
  });

  it('still succeeds after the commit when the temp folder cannot be removed', async () => {
    const s = await setup({ wrapStore: lockedTemp });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok) throw new Error('submit failed');
    const done = await finished(s, submitted.value.job);
    expect(done.state).toBe('succeeded');
    expect(await s.sources()).toContain('dY7Gt90_O98.mp4');
  });

  it('still ends as cancelled when the temp folder cannot be removed', async () => {
    const controller = { cancel: () => undefined as unknown };
    const inspector: ClipInspector = {
      inspect: async () => {
        controller.cancel();
        return fakeLength(343_000).inspect({ path: '', spanMs: 1000 });
      },
    };
    const s = await setup({ inspector, wrapStore: lockedTemp });
    const submitted = await submitDownload(s.deps, { url: URL });
    if (!submitted.ok || submitted.value.job === undefined) throw new Error('submit failed');
    const { job } = submitted.value;
    controller.cancel = () => s.queue.cancel(job.id);
    const done = await finished(s, job);
    expect(done.state).toBe('cancelled');
    expect(await s.sources()).toEqual([]);
  });
});
