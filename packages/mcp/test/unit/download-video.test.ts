import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { engineError, err, type PlanIssue } from '@reelsmith/schema';
import { readdir, rm, utimes } from 'node:fs/promises';
import { createFakeVideoFetcher } from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';
import { submitDownload } from '../../src/application/download-video.js';
import type { VideoFetcher } from '../../src/ports/video-fetcher.port.js';
import { cleanupHomes, codeOf, finished, GIB, setup, URL } from './download-video-setup.js';

afterEach(cleanupHomes);

describe('submitDownload refusals', () => {
  it.each([
    ['a bad link', { url: 'nope' }, 'LINK_INVALID'],
    ['another site', { url: 'https://vimeo.com/123' }, 'LINK_UNSUPPORTED'],
    ['a bad time', { url: URL, from: 'abc' }, 'LINK_RANGE_INVALID'],
    ['a range past the end', { url: URL, from: 10, to: 9999 }, 'LINK_RANGE_INVALID'],
  ])('%s gives its code and queues nothing', async (_name, req, code) => {
    const s = await setup();
    const result = await submitDownload(s.deps, req);
    expect(codeOf(result)).toBe(code);
    expect(await s.queue.findReusable('download:dY7Gt90_O98:all')).toBeUndefined();
  });

  it('refuses a missing downloader, a private video and a too-long one', async () => {
    const missing = await setup({ fetcher: { missing: true } });
    expect(codeOf(await submitDownload(missing.deps, { url: URL }))).toBe('DOWNLOADER_MISSING');
    const priv = await setup({ fetcher: { info: { availability: 'private' } } });
    expect(codeOf(await submitDownload(priv.deps, { url: URL }))).toBe('LINK_PRIVATE');
    const long = await setup({ fetcher: { info: { durationSec: 4 * 3600 } } });
    expect(codeOf(await submitDownload(long.deps, { url: URL }))).toBe('LINK_TOO_LONG');
  });

  it('refuses a part of exactly 3 hours, which analyze would refuse after the download', async () => {
    const s = await setup({ fetcher: { info: { durationSec: 4 * 3600 } } });
    const result = await submitDownload(s.deps, { url: URL, from: 0, to: '3:00:00' });
    expect(codeOf(result)).toBe('LINK_TOO_LONG');
    const under = await submitDownload(s.deps, { url: URL, from: 0, to: '2:59:59' });
    expect(under.ok).toBe(true);
    if (under.ok) await finished(s, under.value.job);
  });

  it('refuses when yt-dlp answers for another video than the link names', async () => {
    const s = await setup({ fetcher: { info: { videoId: 'zzzzzzzzzzz' } } });
    const result = await submitDownload(s.deps, { url: URL });
    expect(codeOf(result)).toBe('DOWNLOAD_FAILED');
    expect(await s.queue.findReusable('download:dY7Gt90_O98:all')).toBeUndefined();
    expect(await s.queue.findReusable('download:zzzzzzzzzzz:all')).toBeUndefined();
  });

  it('refuses a range without ffmpeg', async () => {
    const s = await setup({ fetcher: { noFfmpeg: true } });
    const result = await submitDownload(s.deps, { url: URL, from: 10, to: 20 });
    expect(codeOf(result)).toBe('LINK_RANGE_NEEDS_FFMPEG');
  });

  it('refuses when the disk is too full, saying how much is needed', async () => {
    const s = await setup({ freeBytes: 1 * GIB });
    const result = await submitDownload(s.deps, { url: URL });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('DISK_FULL');
    expect(result.error.message).toMatch(
      /^Not enough free space: need about \d+(\.\d+)? GB, \d+(\.\d+)? GB free\.$/,
    );
    expect(result.error.hint).toBe('Free some space or download a shorter part with from and to.');
  });

  it('says LINK_NETWORK when the probe does not answer in time', async () => {
    const base = createFakeVideoFetcher();
    const slow: VideoFetcher = {
      ...base,
      probe: (_url, opts) =>
        new Promise((resolve) => {
          opts?.signal?.addEventListener('abort', () => {
            resolve(err(engineError('ABORTED', 'stopped')));
          });
        }),
    };
    const s = await setup({ fetcherOverride: slow });
    const result = await submitDownload({ ...s.deps, probeMs: 20 }, { url: URL });
    expect(codeOf(result)).toBe('LINK_NETWORK');
  });
});

describe('submitDownload', () => {
  it('queues one job, and the same request again is the same job', async () => {
    const s = await setup();
    const first = await submitDownload(s.deps, { url: URL });
    const again = await submitDownload(s.deps, {
      url: 'https://www.youtube.com/watch?v=dY7Gt90_O98',
    });
    expect(first.ok && again.ok).toBe(true);
    if (!first.ok || !again.ok) return;
    expect(first.value.job?.id).toMatch(/^dl-/);
    expect(again.value.job?.id).toBe(first.value.job?.id);
    expect(first.value.info.title).toBe('Test video');
    await finished(s, first.value.job);
  });

  it('returns the kept file with no job when it is already downloaded', async () => {
    const s = await setup();
    const first = await submitDownload(s.deps, { url: URL });
    if (!first.ok) throw new Error('submit failed');
    await finished(s, first.value.job);
    const second = await submitDownload(s.deps, { url: URL });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.job).toBeUndefined();
    expect(second.value.existing?.path).toBe(join(s.home, 'sources', 'youtube', 'dY7Gt90_O98.mp4'));
    expect(second.value.existing?.sidecar.videoId).toBe('dY7Gt90_O98');
  });

  it('downloads again when the earlier file is gone', async () => {
    const s = await setup();
    const first = await submitDownload(s.deps, { url: URL });
    if (!first.ok) throw new Error('submit failed');
    await finished(s, first.value.job);
    await rm(join(s.home, 'sources'), { recursive: true });
    const second = await submitDownload(s.deps, { url: URL });
    expect(second.ok && second.value.job?.id).not.toBe(first.value.job?.id);
    if (second.ok) await finished(s, second.value.job);
    expect(await s.sources()).toContain('dY7Gt90_O98.mp4');
  });

  it('warns about low quality without ffmpeg and credits CC BY videos', async () => {
    const s = await setup({
      fetcher: {
        noFfmpeg: true,
        info: { licence: 'Creative Commons Attribution license (reuse allowed)' },
      },
    });
    const result = await submitDownload(s.deps, { url: URL });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const codes = result.value.warnings.map((w: PlanIssue) => w.code);
    expect(codes).toEqual(['LINK_LOW_QUALITY', 'LINK_CREDIT']);
    expect(result.value.warnings[1]?.message).toBe(
      'credit: Test video by Test channel, https://www.youtube.com/watch?v=dY7Gt90_O98 (CC BY)',
    );
    await finished(s, result.value.job);
  });

  it('removes temp folders left untouched for over 7 days', async () => {
    const s = await setup();
    const old = await s.deps.store.tempDir('download:abandoned:all');
    const longAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000);
    await utimes(old, longAgo, longAgo);
    const result = await submitDownload(s.deps, { url: URL });
    if (result.ok) await finished(s, result.value.job);
    expect(await readdir(join(s.home, '.work', 'downloads'))).not.toContain(
      'download_abandoned_all',
    );
  });
});
