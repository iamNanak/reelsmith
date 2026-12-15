import { join } from 'node:path';
import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createYtDlpVideoFetcher } from '../../src/adapters/video/ytdlp-video.adapter.js';
import type { DownloadProgress } from '../../src/ports/video-fetcher.port.js';
import { ALL, fakeRunner, find, listed, req, SAVED, text, URL } from './ytdlp-fake-runner.js';

describe('yt-dlp video adapter: the saved file, progress and the version check', () => {
  it('finds the file when Windows garbled the printed path (non-ASCII home)', async () => {
    const { runner } = fakeRunner({ lines: ['C:\\Users\\ZoÃ«\\.reelsmith\\dY7Gt90_O98.mp4'] });
    const r = await createYtDlpVideoFetcher({ runner, ...SAVED, findBinary: find(ALL) }).download(
      req,
    );
    expect(r).toEqual({
      ok: true,
      value: { path: join('/w/dl', 'dY7Gt90_O98.mp4'), lowQuality: false },
    });
  });
  it('skips partial files and prefers the .mp4', async () => {
    const names = ['dY7Gt90_O98.mp4.part', 'dY7Gt90_O98.mp4.ytdl', 'dY7Gt90_O98.temp.mp4'];
    const pick = async (files: string[]) => {
      const { runner } = fakeRunner({ lines: [] });
      const fetcher = createYtDlpVideoFetcher({
        runner,
        listDir: listed(files),
        findBinary: find(ALL),
      });
      const r = await fetcher.download(req);
      return r.ok ? r.value.path : r.error.code;
    };
    expect(await pick(names)).toBe('DOWNLOAD_FAILED');
    expect(await pick([...names, 'other.mp4', 'dY7Gt90_O98.webm'])).toBe(
      join('/w/dl', 'dY7Gt90_O98.webm'),
    );
    expect(await pick(['dY7Gt90_O98.webm', 'dY7Gt90_O98.mp4'])).toBe(
      join('/w/dl', 'dY7Gt90_O98.mp4'),
    );
  });
  it('skips yt-dlp format intermediates and picks the merged file', async () => {
    const pick = async (files: string[]) => {
      const { runner } = fakeRunner({ lines: [] });
      const fetcher = createYtDlpVideoFetcher({
        runner,
        listDir: listed(files),
        findBinary: find(ALL),
      });
      const r = await fetcher.download(req);
      return r.ok ? r.value.path : r.error.code;
    };
    expect(await pick(['dY7Gt90_O98.f137.mp4', 'dY7Gt90_O98.f251-9.webm'])).toBe('DOWNLOAD_FAILED');
    expect(await pick(['dY7Gt90_O98.f137.mp4', 'dY7Gt90_O98.mp4'])).toBe(
      join('/w/dl', 'dY7Gt90_O98.mp4'),
    );
  });
  it('reports progress only when the whole percent changes', async () => {
    const { runner } = fakeRunner({
      lines: [
        'RSP downloading 100 NA 10000 137',
        'RSP downloading 101 NA 10000 137',
        'RSP downloading 102 NA 10000 137',
        'RSP downloading 5000 NA 10000 137',
      ],
    });
    const seen: DownloadProgress[] = [];
    await createYtDlpVideoFetcher({ runner, ...SAVED, findBinary: find(ALL) }).download(
      { ...req, expectedBytes: 10_000 },
      { onProgress: (p) => seen.push(p) },
    );
    expect(seen.filter((p) => p.stage === 'downloading')).toHaveLength(2);
  });
  it('checks the yt-dlp version once for available and probe together', async () => {
    const json = JSON.stringify({ id: 'dY7Gt90_O98', title: 'T', channel: 'C', duration: 343 });
    const { runner, ran } = fakeRunner({
      run: (cmd) =>
        ok({ exitCode: 0, stdout: text(cmd.args.includes('-J') ? json : 'v1'), stderrTail: '' }),
    });
    const fetcher = createYtDlpVideoFetcher({ runner, ...SAVED, findBinary: find(ALL) });
    await fetcher.available();
    await fetcher.probe(URL);
    expect(ran.filter((c) => c.args.includes('--version'))).toHaveLength(1);
  });
});
