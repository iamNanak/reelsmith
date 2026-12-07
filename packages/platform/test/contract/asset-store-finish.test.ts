import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createNodeAssetStore,
  type AssetEntry,
  type AssetFinisher,
  type AssetManifest,
} from '@reelsmith/platform';
import { bytes, sha256, startAssetServer, type AssetServer } from '../fixtures/asset-server.js';

const ORIGINAL = bytes(12_000, 7);
let root = '';
let server: AssetServer;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'reelsmith-finish-'));
  server = await startAssetServer({ '/mirror/song.wav': { body: ORIGINAL } });
});
afterEach(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

function manifest(url: string, mirrors: string[] = []): AssetManifest {
  const file = { path: 'originals/song.wav', url, mirrors, sha256: sha256(ORIGINAL), size: 12_000 };
  const entry: AssetEntry = {
    id: 'music:song',
    kind: 'music',
    title: 'Song',
    licence: 'CC0-1.0',
    sourcePage: 'https://example.org/song',
    files: [file],
  };
  return { kind: 'music', dir: 'music', entries: [entry] };
}

/** Writes `<dir>/song.flac` from the original, as music's processing step would. */
function flacFinisher(calls: string[], fail = false): AssetFinisher {
  return {
    isFinished: (_entry, dir) => Promise.resolve(existsSync(join(dir, 'song.flac'))),
    finish: async (entry, { dir }) => {
      calls.push(entry.id);
      if (fail) return err(engineError('MUSIC_VERIFY_FAILED', 'too quiet'));
      const original = await readFile(join(dir, 'originals', 'song.wav'));
      await writeFile(join(dir, 'song.flac'), original.subarray(0, 100));
      return ok(undefined);
    },
  };
}

describe('mirrors', () => {
  it('falls back to a pinned mirror when the source is gone', async () => {
    const store = createNodeAssetStore({
      manifests: [manifest(server.url('/gone/song.wav'), [server.url('/mirror/song.wav')])],
      root,
    });
    const done = await store.ensure(['music:song']);
    expect(done).toMatchObject({ ok: true, value: { installed: ['music:song'] } });
    expect(server.requests.map((r) => r.url)).toEqual(['/gone/song.wav', '/mirror/song.wav']);
  });

  it('names every URL it tried when all fail', async () => {
    const store = createNodeAssetStore({
      manifests: [manifest(server.url('/a.wav'), [server.url('/b.wav')])],
      root,
    });
    const done = await store.ensure(['music:song']);
    expect(!done.ok && done.error.code).toBe('ASSET_DOWNLOAD_FAILED');
    expect(!done.ok && done.error.message).toContain('/b.wav');
  });
});

describe('finishers', () => {
  it('runs the finish step after the download; installed means finished', async () => {
    const calls: string[] = [];
    const store = createNodeAssetStore({
      manifests: [manifest(server.url('/mirror/song.wav'))],
      root,
      finishers: { music: flacFinisher(calls) },
    });
    expect((await store.list())[0]).toMatchObject({ state: 'available', downloadBytes: 12_000 });
    const progress: string[] = [];
    const done = await store.ensure(['music:song'], { onProgress: (p) => progress.push(p.stage) });
    expect(done.ok).toBe(true);
    expect(calls).toEqual(['music:song']);
    expect(progress).toContain('process');
    expect((await store.list())[0]?.state).toBe('installed');
    // The original may be deleted to save space; the finished track still counts.
    await rm(join(root, 'music', 'originals'), { recursive: true });
    expect((await store.list())[0]?.state).toBe('installed');
    expect(await store.ensure(['music:song'])).toMatchObject({
      value: { present: ['music:song'] },
    });
    expect(calls).toHaveLength(1);
  });

  it('downloads nothing again when only the finish step is missing', async () => {
    const calls: string[] = [];
    const finisher = flacFinisher(calls, true);
    const store = createNodeAssetStore({
      manifests: [manifest(server.url('/mirror/song.wav'))],
      root,
      finishers: { music: finisher },
    });
    const failed = await store.ensure(['music:song']);
    expect(!failed.ok && failed.error.code).toBe('MUSIC_VERIFY_FAILED');
    expect((await store.list())[0]).toMatchObject({ state: 'available', downloadBytes: 0 });
    const fixed = createNodeAssetStore({
      manifests: [manifest(server.url('/mirror/song.wav'))],
      root,
      finishers: { music: flacFinisher(calls) },
    });
    expect((await fixed.ensure(['music:song'])).ok).toBe(true);
    expect(server.requests).toHaveLength(1);
  });
});
