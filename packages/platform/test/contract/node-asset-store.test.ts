import { existsSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ASSET_USER_AGENT,
  createNodeAssetStore,
  createNodeHttpClient,
  type AssetEntry,
  type AssetManifest,
  type NodeAssetStoreOptions,
} from '@reelsmith/platform';
import {
  bytes,
  makeZip,
  sha256,
  startAssetServer,
  type AssetServer,
  type ServedFile,
} from '../fixtures/asset-server.js';
import { assetStoreContract } from './asset-store.contract.js';

const ALPHA = bytes(5_000, 1);
const BETA = bytes(40_000, 2);
const LICENCE = Buffer.from('SIL OPEN FONT LICENSE Version 1.1');
const ZIPPED = bytes(9_000, 3);
const ZIP = makeZip({ 'extras/ttf/Zed-Bold.ttf': ZIPPED, 'LICENSE.txt': LICENCE });

let root = '';
const servers: AssetServer[] = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'reelsmith-assets-'));
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await rm(root, { recursive: true, force: true });
});

function entry(id: string, files: AssetEntry['files']): AssetEntry {
  const kind = id.split(':')[0] ?? '';
  return { id, kind, title: id, licence: 'OFL-1.1', sourcePage: 'https://example.org', files };
}

function file(server: AssetServer, path: string, body: Buffer) {
  return { path, url: server.url(`/${path}`), sha256: sha256(body), size: body.length };
}

function zipped(server: AssetServer, path: string, body: Buffer) {
  return { ...file(server, path, body), url: server.url('/zed.zip') };
}

function manifests(server: AssetServer): AssetManifest[] {
  const alpha = entry('font:alpha', [file(server, 'alpha/Alpha-Regular.ttf', ALPHA)]);
  const zed = entry('font:zed', [
    { ...zipped(server, 'zed/Zed-Bold.ttf', ZIPPED), archive: zipOf('extras/ttf/Zed-Bold.ttf') },
    { ...zipped(server, 'zed/LICENSE.txt', LICENCE), archive: zipOf('LICENSE.txt') },
  ]);
  const beta = entry('model:beta', [file(server, 'beta.onnx', BETA)]);
  return [
    { kind: 'font', dir: 'fonts', entries: [alpha, zed] },
    { kind: 'model', dir: 'models', entries: [beta] },
  ];
}

function zipOf(name: string) {
  return { entry: name, sha256: sha256(ZIP), size: ZIP.length };
}

async function serve(overrides: Record<string, Partial<ServedFile>> = {}) {
  const base: Record<string, ServedFile> = {
    '/alpha/Alpha-Regular.ttf': { body: ALPHA },
    '/beta.onnx': { body: BETA },
    '/zed.zip': { body: ZIP },
  };
  for (const [path, change] of Object.entries(overrides)) {
    base[path] = { body: Buffer.alloc(0), ...base[path], ...change };
  }
  const server = await startAssetServer(base);
  servers.push(server);
  return server;
}

function storeFor(server: AssetServer, extra: Partial<NodeAssetStoreOptions> = {}) {
  return createNodeAssetStore({ manifests: manifests(server), root, ...extra });
}

assetStoreContract('node (local HTTP server)', async () => {
  const server = await serve();
  const store = storeFor(server);
  const [fonts, models] = manifests(server);
  return { store, entries: [...(fonts?.entries ?? []), ...(models?.entries ?? [])] };
});

describe('createNodeAssetStore', () => {
  it('saves files under <root>/<kind dir>, verified, with a generic User-Agent', async () => {
    const server = await serve();
    const result = await storeFor(server).ensure(['font:alpha']);
    expect(result.ok).toBe(true);
    const saved = await readFile(join(root, 'fonts', 'alpha', 'Alpha-Regular.ttf'));
    expect(sha256(saved)).toBe(sha256(ALPHA));
    expect(server.requests.map((r) => r.userAgent)).toEqual([ASSET_USER_AGENT]);
    const left = await readdir(join(root, 'fonts', 'alpha'));
    expect(left.filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('puts a kind in its own folder when asked (REELSMITH_MODELS_DIR)', async () => {
    const server = await serve();
    const models = join(root, 'elsewhere');
    const store = storeFor(server, { dirs: { model: models } });
    expect(store.dir('model')).toBe(models);
    await store.ensure(['model:beta']);
    expect(existsSync(join(models, 'beta.onnx'))).toBe(true);
  });

  it('resumes a dropped download with a byte range', async () => {
    const server = await serve({ '/beta.onnx': { dropAfter: 16_384 } });
    const result = await storeFor(server).ensure(['model:beta']);
    expect(result).toMatchObject({ ok: true, value: { installed: ['model:beta'] } });
    expect(server.requests.map((r) => r.range)).toEqual([undefined, 'bytes=16384-']);
    expect(sha256(await readFile(join(root, 'models', 'beta.onnx')))).toBe(sha256(BETA));
  });

  it('resumes from a .part left by an earlier run', async () => {
    const server = await serve();
    await mkdir(join(root, 'models'), { recursive: true });
    await writeFile(join(root, 'models', 'beta.onnx.part'), BETA.subarray(0, 10_000));
    expect((await storeFor(server).ensure(['model:beta'])).ok).toBe(true);
    expect(server.requests.map((r) => r.range)).toEqual(['bytes=10000-']);
  });

  it('starts over when the server ignores the range', async () => {
    const server = await serve({ '/beta.onnx': { noRanges: true } });
    await mkdir(join(root, 'models'), { recursive: true });
    await writeFile(join(root, 'models', 'beta.onnx.part'), BETA.subarray(0, 10_000));
    expect((await storeFor(server).ensure(['model:beta'])).ok).toBe(true);
    expect(sha256(await readFile(join(root, 'models', 'beta.onnx')))).toBe(sha256(BETA));
  });

  it('deletes a file whose sha256 is wrong and says ASSET_CHECKSUM', async () => {
    const server = await serve({ '/beta.onnx': { body: bytes(BETA.length, 9) } });
    const result = await storeFor(server).ensure(['model:beta']);
    expect(result).toMatchObject({ ok: false, error: { code: 'ASSET_CHECKSUM' } });
    expect(await readdir(join(root, 'models'))).toEqual(['.locks']);
  });

  it('offline: ASSET_DOWNLOAD_FAILED with a hint, nothing installed', async () => {
    const server = await serve();
    const store = storeFor(server);
    await server.close();
    servers.length = 0;
    const result = await store.ensure(['font:alpha']);
    expect(result).toMatchObject({ ok: false, error: { code: 'ASSET_DOWNLOAD_FAILED' } });
    expect(!result.ok && result.error.hint).toMatch(/internet connection.*HTTPS_PROXY/);
    expect((await store.list('font'))[0]?.state).toBe('available');
  });

  it('an HTTP error is ASSET_DOWNLOAD_FAILED naming the status', async () => {
    const server = await serve();
    const store = createNodeAssetStore({
      manifests: [
        {
          kind: 'font',
          dir: 'fonts',
          entries: [entry('font:gone', [file(server, 'gone.ttf', ALPHA)])],
        },
      ],
      root,
    });
    const result = await store.ensure(['font:gone']);
    expect(!result.ok && result.error.message).toContain('HTTP 404');
  });

  it('follows redirects (GitHub and Hugging Face send them)', async () => {
    const server = await serve({
      '/alpha/Alpha-Regular.ttf': { redirectTo: '/cdn/alpha.ttf' },
      '/cdn/alpha.ttf': { body: ALPHA },
    });
    expect((await storeFor(server).ensure(['font:alpha'])).ok).toBe(true);
    expect(server.requests.map((r) => r.url)).toEqual([
      '/alpha/Alpha-Regular.ttf',
      '/cdn/alpha.ttf',
    ]);
  });

  it('pulls files out of an upstream zip, checking the zip and each file', async () => {
    const server = await serve();
    const result = await storeFor(server).ensure(['font:zed']);
    expect(result).toMatchObject({ ok: true, value: { installed: ['font:zed'] } });
    expect(sha256(await readFile(join(root, 'fonts', 'zed', 'Zed-Bold.ttf')))).toBe(sha256(ZIPPED));
    expect(await readFile(join(root, 'fonts', 'zed', 'LICENSE.txt'), 'utf8')).toContain(
      'OPEN FONT',
    );
    expect(server.requests).toHaveLength(1);
    expect(existsSync(join(root, 'fonts', '.downloads'))).toBe(true);
    expect(await readdir(join(root, 'fonts', '.downloads'))).toEqual([]);
  });

  it('two stores (two servers on one machine) download an asset once', async () => {
    const server = await serve({ '/beta.onnx': { chunkDelayMs: 2 } });
    const [a, b] = await Promise.all([
      storeFor(server).ensure(['model:beta']),
      storeFor(server).ensure(['model:beta']),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(server.requests).toHaveLength(1);
    const reports = [a, b].map((r) => (r.ok ? [...r.value.installed, ...r.value.present] : []));
    expect(reports).toEqual([['model:beta'], ['model:beta']]);
  });

  it('abort stops the download, keeps the .part and the next ensure resumes', async () => {
    const server = await serve({ '/beta.onnx': { chunkDelayMs: 5 } });
    const controller = new AbortController();
    const store = storeFor(server);
    const pending = store.ensure(['model:beta'], {
      signal: controller.signal,
      // Abort once bytes are on disk, not just counted: a slow disk (Windows CI) may not have
      // written any yet, and an empty part rightly starts over instead of resuming.
      onProgress: (p) => {
        const onDisk = statSync(join(root, 'models', 'beta.onnx.part'), { throwIfNoEntry: false });
        if (p.percent >= 20 && (onDisk?.size ?? 0) > 0) controller.abort();
      },
    });
    expect(await pending).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(existsSync(join(root, 'models', 'beta.onnx.part'))).toBe(true);
    expect(existsSync(join(root, 'models', '.locks', 'model_beta.lock'))).toBe(false);
    expect((await store.ensure(['model:beta'])).ok).toBe(true);
    expect(server.requests.at(-1)?.range).toMatch(/^bytes=\d+-$/);
  });

  it('takes over a lock left by a process that died', async () => {
    const server = await serve();
    await mkdir(join(root, 'models', '.locks'), { recursive: true });
    const lock = JSON.stringify({ pid: 999_999_999, host: (await import('node:os')).hostname() });
    await writeFile(join(root, 'models', '.locks', 'model_beta.lock'), lock);
    expect((await storeFor(server).ensure(['model:beta'])).ok).toBe(true);
  });

  it('lists bundled entries as bundled and points into the bundled folder', async () => {
    const server = await serve();
    const bundled = {
      ...entry('font:core', [file(server, 'core/Core.ttf', ALPHA)]),
      bundled: true,
    };
    const store = createNodeAssetStore({
      manifests: [{ kind: 'font', dir: 'fonts', bundledDir: '/app/fonts', entries: [bundled] }],
      root,
    });
    expect(await store.list()).toMatchObject([
      { id: 'font:core', state: 'bundled', downloadBytes: 0 },
    ]);
    expect(await store.path('font:core')).toEqual({
      ok: true,
      value: join('/app/fonts', 'core/Core.ttf'),
    });
    expect(await store.ensure(['font:core'])).toMatchObject({
      ok: true,
      value: { present: ['font:core'] },
    });
    expect(server.requests).toEqual([]);
  });

  it('a damaged installed file counts as not installed and is fetched again', async () => {
    const server = await serve();
    const store = storeFor(server);
    await store.ensure(['font:alpha']);
    await writeFile(join(root, 'fonts', 'alpha', 'Alpha-Regular.ttf'), bytes(ALPHA.length, 7));
    expect((await store.list('font'))[0]?.state).toBe('available');
    expect((await store.ensure(['font:alpha'])).ok).toBe(true);
    expect(server.requests).toHaveLength(2);
  });

  it('an asset whose manifest grew after install counts as not installed and fetches only the new file', async () => {
    const extra = bytes(7_000, 5);
    const server = await serve({ '/alpha/Extra.ttf': { body: extra } });
    const first = file(server, 'alpha/Alpha-Regular.ttf', ALPHA);
    const second = file(server, 'alpha/Extra.ttf', extra);
    const storeWith = (files: AssetEntry['files']) =>
      createNodeAssetStore({
        manifests: [{ kind: 'font', dir: 'fonts', entries: [entry('font:alpha', files)] }],
        root,
      });
    expect((await storeWith([first]).ensure(['font:alpha'])).ok).toBe(true);
    server.requests.length = 0;

    const grown = storeWith([first, second]);
    expect(await grown.list('font')).toMatchObject([
      { id: 'font:alpha', state: 'available', downloadBytes: extra.length },
    ]);
    expect((await grown.ensure(['font:alpha'])).ok).toBe(true);
    expect(server.requests.map((r) => r.url)).toEqual(['/alpha/Extra.ttf']);
    expect((await grown.list('font'))[0]?.state).toBe('installed');
  });

  it('goes through HTTP_PROXY when it is set', async () => {
    const proxy = await serve();
    const far = 'http://assets.invalid';
    const remote = {
      kind: 'font',
      dir: 'fonts',
      entries: [
        entry('font:alpha', [
          { ...file(proxy, 'alpha/A.ttf', ALPHA), url: `${far}/alpha/Alpha-Regular.ttf` },
        ]),
      ],
    };
    const http = createNodeHttpClient({ env: { HTTP_PROXY: proxy.origin } });
    const store = createNodeAssetStore({ manifests: [remote], root, http });
    expect((await store.ensure(['font:alpha'])).ok).toBe(true);
    expect(proxy.requests.map((r) => r.url)).toEqual([`${far}/alpha/Alpha-Regular.ttf`]);
  });

  it('refuses a manifest with an unsafe path', () => {
    const bad = entry('font:bad', [
      { path: '../escape.ttf', url: 'https://x/y', sha256: 'a'.repeat(64), size: 1 },
    ]);
    expect(() =>
      createNodeAssetStore({ manifests: [{ kind: 'font', dir: 'fonts', entries: [bad] }], root }),
    ).toThrow(/unsafe path/);
  });
});
