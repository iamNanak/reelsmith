import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HttpClient } from '@reelsmith/platform';
import { err } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createOpenverseSource,
  OPENVERSE_API,
} from '../../src/adapters/broll/openverse-broll.adapter.js';
import { getCapped } from '../../src/adapters/broll/http-body.js';
import { fakeHttp, JPEG, openverseItem, uuid, type Canned } from '../support/fake-http.js';

const json = (value: unknown): Canned => ({ body: JSON.stringify(value) });
const noWait = { sleep: () => Promise.resolve(), minIntervalMs: 0 };

async function source(routes: Parameters<typeof fakeHttp>[0]) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'rs-broll-'));
  const { http, asked } = fakeHttp(routes);
  const now = () => new Date('2026-12-10T10:00:00Z');
  return { web: createOpenverseSource({ http, cacheDir, now, ...noWait }), asked, cacheDir };
}

describe('Openverse B-roll source', () => {
  it('searches CC0 and public-domain pictures only, and keeps only big raster ones', async () => {
    const results = [
      openverseItem(uuid(1), { tags: [{ name: 'cinema', accuracy: null }, { name: 'seats' }] }),
      openverseItem(uuid(2), { license: 'by-sa' }),
      openverseItem(uuid(3), { url: 'https://pics.example/a.svg', filetype: 'svg' }),
      openverseItem(uuid(4), { width: 300, height: 200 }),
      openverseItem(uuid(5), { license: 'pdm', title: null }),
    ];
    const { web, asked } = await source(() => json({ results }));
    const found = await web.search('big screen', 3);
    expect(found.ok && found.value.map((c) => [c.id, c.licence, c.title])).toEqual([
      [`openverse:${uuid(1)}`, 'CC0 1.0', 'Picture 1111'],
      [`openverse:${uuid(5)}`, 'Public Domain Mark 1.0', 'Untitled'],
    ]);
    expect(found.ok && found.value[0]?.tags).toEqual(['cinema', 'seats']);
    const url = new URL(asked[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(OPENVERSE_API);
    expect(url.searchParams.get('q')).toBe('big screen');
    expect(url.searchParams.get('license')).toBe('cc0,pdm');
    expect(url.searchParams.get('mature')).toBe('false');
  });

  it('retries once after a server error, then says what failed', async () => {
    const retried = await source(() => [
      { status: 504 },
      json({ results: [openverseItem(uuid(1))] }),
    ]);
    expect((await retried.web.search('cinema', 2)).ok).toBe(true);
    const down = await source(() => ({ status: 503 }));
    const failed = await down.web.search('cinema', 2);
    expect(!failed.ok && failed.error.code).toBe('BROLL_SEARCH_FAILED');
    expect(down.asked).toHaveLength(2);
  });

  it('downloads a picture with its provenance record, then reuses it without the network', async () => {
    const id = uuid(1);
    const { web, asked, cacheDir } = await source((url) =>
      url.startsWith(OPENVERSE_API) ? json(openverseItem(id)) : { body: JPEG },
    );
    const file = await web.fetch(id);
    if (!file.ok) throw new Error(file.error.message);
    expect(file.value.path).toBe(join(cacheDir, 'openverse', `${id}.jpg`));
    expect(file.value.downloadedBytes).toBe(JPEG.length);
    const record = JSON.parse(await readFile(file.value.recordPath ?? '', 'utf8')) as Record<
      string,
      unknown
    >;
    expect(record).toMatchObject({
      file: `${id}.jpg`,
      url: `https://pics.example/${id}.jpg`,
      downloadedAt: '2026-12-10T10:00:00.000Z',
      candidate: {
        licence: 'CC0 1.0',
        creator: 'Someone',
        sourcePage: `https://pics.example/page/${id}`,
      },
    });
    const calls = asked.length;
    const again = await web.fetch(id);
    expect(again.ok && again.value.downloadedBytes).toBe(0);
    expect(asked).toHaveLength(calls);
  });

  it('refuses a picture that is not free, not a picture, too big, or not an id', async () => {
    const notFree = await source(() => json(openverseItem(uuid(1), { license: 'by' })));
    const refused = await notFree.web.fetch(uuid(1));
    expect(!refused.ok && refused.error.code).toBe('BROLL_NOT_FREE');
    const html = await source((url) =>
      url.startsWith(OPENVERSE_API) ? json(openverseItem(uuid(2))) : { body: '<html>' },
    );
    const page = await html.web.fetch(uuid(2));
    expect(!page.ok && page.error.code).toBe('BROLL_NOT_A_PICTURE');
    const huge = await source((url) =>
      url.startsWith(OPENVERSE_API)
        ? json(openverseItem(uuid(3)))
        : { body: JPEG, length: 50_000_000 },
    );
    const big = await huge.web.fetch(uuid(3));
    expect(!big.ok && big.error.code).toBe('BROLL_TOO_BIG');
    const odd = await notFree.web.fetch('../../etc/passwd');
    expect(!odd.ok && odd.error.code).toBe('BROLL_UNKNOWN');
  });

  it('gives a thumbnail when the preview is a picture', async () => {
    const { web, asked } = await source(() => ({ body: JPEG }));
    expect(await web.thumbnail(uuid(1))).toMatchObject({ mimeType: 'image/jpeg' });
    expect(asked[0]).toBe(`${OPENVERSE_API}${uuid(1)}/thumb/`);
    const none = await source(() => ({ body: 'nope' }));
    expect(await none.web.thumbnail(uuid(1))).toBeUndefined();
  });

  it('spaces its calls out to stay under the rate limit', async () => {
    const waits: number[] = [];
    const cacheDir = await mkdtemp(join(tmpdir(), 'rs-broll-'));
    const { http } = fakeHttp(() => json({ results: [] }));
    const sleep = (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    };
    const web = createOpenverseSource({ http, cacheDir, sleep, minIntervalMs: 60_000 });
    await Promise.all([web.search('a', 1), web.search('b', 1)]);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(59_000);
  });
});

describe('getCapped', () => {
  const hanging: HttpClient = {
    get: (_url, options) =>
      new Promise((resolve) => {
        options.signal?.addEventListener('abort', () => {
          resolve(err({ kind: 'aborted', reason: 'aborted' }));
        });
      }),
  };

  it('gives up on a server that does not answer, so one slow search never holds up the rest', async () => {
    const got = await getCapped({
      http: hanging,
      url: 'https://slow.example/x',
      maxBytes: 10,
      timeoutMs: 30,
    });
    expect(!got.ok && got.error.code).toBe('BROLL_SEARCH_FAILED');
    expect(!got.ok && got.error.message).toContain('slow.example: no answer in 0.03 s');
  });

  it('says ABORTED when the caller stopped it', async () => {
    const stop = new AbortController();
    const pending = getCapped({
      http: hanging,
      url: 'https://slow.example/x',
      maxBytes: 10,
      signal: stop.signal,
    });
    stop.abort();
    const got = await pending;
    expect(!got.ok && got.error.code).toBe('ABORTED');
  });
});
