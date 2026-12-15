import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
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
    expect(await store.find('abc.mp4', 'abc')).toBeUndefined();
    const saved = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(saved).toEqual({ ok: true, value: join(home, 'sources', 'youtube', 'abc.mp4') });
    expect(await store.find('abc.mp4', 'abc')).toEqual({
      path: join(home, 'sources', 'youtube', 'abc.mp4'),
      sidecar,
    });
    await rm(join(home, 'sources', 'youtube', 'abc.mp4.json'));
    expect(await store.find('abc.mp4', 'abc')).toBeUndefined();
  });

  it('tempDir refreshes the mtime of an existing folder, so a resumed one is not stale', async () => {
    const store = createFsSourceStore(home);
    const folder = await store.tempDir('k');
    const old = new Date(Date.now() - 6 * 24 * 3600 * 1000);
    await utimes(folder, old, old);
    await store.tempDir('k');
    expect(Date.now() - (await stat(folder)).mtimeMs).toBeLessThan(60_000);
  });

  it('never overwrites, and removeTemp deletes the folder', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc.mp4'), 'older file');
    const folder = await store.tempDir('k');
    await writeFile(join(folder, 'abc.mp4'), 'new');
    const result = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(result.ok).toBe(false);
    expect(await readFile(join(dir, 'abc.mp4'), 'utf8')).toBe('older file');
    await store.removeTemp('k');
    await expect(stat(folder)).rejects.toThrow();
  });

  it('writes the sidecar before the video, so a lone sidecar is not a saved video', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc.mp4.json'), JSON.stringify(sidecar));
    expect(await store.find('abc.mp4', 'abc')).toBeUndefined();
  });

  it('adopts an orphan video of the same size and refuses one of another size', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc.mp4'), 'video');
    const folder = await store.tempDir('k');
    await writeFile(join(folder, 'abc.mp4'), 'video');
    const adopted = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(adopted.ok).toBe(true);
    expect((await store.find('abc.mp4', 'abc'))?.sidecar).toEqual(sidecar);
    await rm(join(dir, 'abc.mp4.json'));
    await writeFile(join(folder, 'abc.mp4'), 'a different size');
    const refused = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(refused.ok).toBe(false);
  });

  it('turns a failed sidecar write into DOWNLOAD_FAILED and leaves the video in the temp folder', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(join(dir, 'abc.mp4.json'), { recursive: true });
    const folder = await store.tempDir('k');
    await writeFile(join(folder, 'abc.mp4'), 'video');
    const result = await store.commit({
      tempFile: join(folder, 'abc.mp4'),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DOWNLOAD_FAILED');
    await expect(stat(join(folder, 'abc.mp4'))).resolves.toBeDefined();
    await expect(stat(join(dir, 'abc.mp4'))).rejects.toThrow();
  });

  it('reuses a saved file only when its sidecar names the same video id', async () => {
    const store = createFsSourceStore(home);
    const dir = join(home, 'sources', 'youtube');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc.mp4'), 'video');
    await writeFile(join(dir, 'abc.mp4.json'), JSON.stringify(sidecar));
    expect(await store.find('abc.mp4', 'ABC')).toBeUndefined();
    expect((await store.find('abc.mp4', 'abc'))?.sidecar.videoId).toBe('abc');
  });

  it('removeStaleTemps deletes only temp folders older than the limit', async () => {
    const store = createFsSourceStore(home);
    await store.removeStaleTemps(1000);
    const old = await store.tempDir('old');
    const fresh = await store.tempDir('fresh');
    const weekAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000);
    await utimes(old, weekAgo, weekAgo);
    await store.removeStaleTemps(7 * 24 * 3600 * 1000);
    expect(await readdir(join(home, '.work', 'downloads'))).toEqual(['fresh']);
    await expect(stat(fresh)).resolves.toBeDefined();
  });
});

const codeError = (code: string): Error => Object.assign(new Error(code), { code });

async function tempVideo(store: ReturnType<typeof createFsSourceStore>): Promise<string> {
  const folder = await store.tempDir('k');
  await writeFile(join(folder, 'abc.mp4'), 'video');
  return join(folder, 'abc.mp4');
}

describe('fs source store moves on awkward disks', () => {
  it('retries a rename that Windows refuses for a moment (EPERM, EBUSY)', async () => {
    const failures = ['EPERM', 'EBUSY'];
    const store = createFsSourceStore(home, {
      retryDelayMs: 1,
      fs: {
        rename: async (from, to) => {
          const code = failures.shift();
          if (code !== undefined) throw codeError(code);
          await rename(from, to);
        },
      },
    });
    const saved = await store.commit({
      tempFile: await tempVideo(store),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(saved.ok).toBe(true);
    expect(await readFile(join(home, 'sources', 'youtube', 'abc.mp4'), 'utf8')).toBe('video');
  });

  it('gives up after 5 retries with DOWNLOAD_FAILED and keeps the temp file', async () => {
    let calls = 0;
    const store = createFsSourceStore(home, {
      retryDelayMs: 1,
      fs: {
        rename: () => {
          calls += 1;
          return Promise.reject(codeError('EBUSY'));
        },
      },
    });
    const tempFile = await tempVideo(store);
    const saved = await store.commit({ tempFile, fileName: 'abc.mp4', sidecar });
    expect(!saved.ok && saved.error.code).toBe('DOWNLOAD_FAILED');
    expect(calls).toBe(6);
    await expect(stat(tempFile)).resolves.toBeDefined();
  });

  it('copies then deletes across disks (EXDEV)', async () => {
    const store = createFsSourceStore(home, {
      fs: { rename: () => Promise.reject(codeError('EXDEV')) },
    });
    const tempFile = await tempVideo(store);
    const saved = await store.commit({ tempFile, fileName: 'abc.mp4', sidecar });
    expect(saved.ok).toBe(true);
    expect(await readFile(join(home, 'sources', 'youtube', 'abc.mp4'), 'utf8')).toBe('video');
    await expect(stat(tempFile)).rejects.toThrow();
  });

  it('never moves onto a file that appeared while retrying', async () => {
    const target = join(home, 'sources', 'youtube', 'abc.mp4');
    const store = createFsSourceStore(home, {
      retryDelayMs: 1,
      fs: {
        rename: async () => {
          await writeFile(target, 'someone else');
          throw codeError('EPERM');
        },
      },
    });
    const saved = await store.commit({
      tempFile: await tempVideo(store),
      fileName: 'abc.mp4',
      sidecar,
    });
    expect(!saved.ok && saved.error.message).toBe(
      'A file with that name already exists in sources.',
    );
    expect(await readFile(target, 'utf8')).toBe('someone else');
  });
});
