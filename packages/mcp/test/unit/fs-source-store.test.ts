import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFsSourceStore } from '../../src/adapters/fs-source-store.adapter.js';

const sidecar = {
  url: 'https://www.youtube.com/watch?v=abc',
  videoId: 'abc',
  title: 'T',
  channel: 'C',
  downloadedAt: '2026-12-15T00:00:00.000Z',
  ytDlpVersion: '2026.1.1',
};

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'reelsmith-src-'));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('fs source store', () => {
  it('commits a file with its sidecar and finds it only when both exist', async () => {
    const store = createFsSourceStore(home);
    const folder = await store.tempDir('download:abc:all');
    expect(folder).toBe(join(home, '.work', 'downloads', 'download_abc_all'));
    await writeFile(join(folder, 'abc.mp4'), 'video');
    expect(await store.find('abc.mp4')).toBeUndefined();
    const saved = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(saved).toEqual({ ok: true, value: join(home, 'sources', 'youtube', 'abc.mp4') });
    expect(await store.find('abc.mp4')).toEqual({
      path: join(home, 'sources', 'youtube', 'abc.mp4'),
      sidecar,
    });
    await rm(join(home, 'sources', 'youtube', 'abc.mp4.json'));
    expect(await store.find('abc.mp4')).toBeUndefined();
  });

  it('never overwrites, and removeTemp deletes the folder', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc.mp4'), 'old');
    const folder = await store.tempDir('k');
    await writeFile(join(folder, 'abc.mp4'), 'new');
    const result = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(result.ok).toBe(false);
    expect(await readFile(join(dir, 'abc.mp4'), 'utf8')).toBe('old');
    await store.removeTemp('k');
    await expect(stat(folder)).rejects.toThrow();
  });
});
