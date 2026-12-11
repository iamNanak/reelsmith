import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBrollLibrary } from '../../src/adapters/broll/broll-library.adapter.js';
import { createFolderSource } from '../../src/adapters/broll/folder-broll.adapter.js';
import { wordsOf } from '../../src/domain/footage-words.js';
import { createOpenverseSource } from '../../src/adapters/broll/openverse-broll.adapter.js';
import { fakeHttp, JPEG, openverseItem, uuid } from '../support/fake-http.js';

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'rs-own-'));
  await mkdir(join(dir, 'trips'));
  await writeFile(join(dir, 'BigScreen-night.jpg'), JPEG);
  await writeFile(join(dir, 'trips', 'IMG_0042.png'), JPEG);
  await writeFile(join(dir, 'trips', 'IMG_0042.txt'), 'Old cinema screens in Mumbai');
  await writeFile(join(dir, 'notes.txt'), 'big screen');
  await writeFile(join(dir, '.hidden.jpg'), JPEG);
  return dir;
}

describe("the user's own B-roll folder", () => {
  it('splits names into words, singular', () => {
    expect(wordsOf('Great-Wall_at dawnLights2.jpg')).toEqual([
      'great',
      'wall',
      'at',
      'dawn',
      'light',
      'jpg',
    ]);
  });

  it('matches pictures by file name and notes, best first', async () => {
    const own = createFolderSource({ dir: await folder() });
    const found = await own.search('big screen', 5);
    expect(found.map((c) => [c.id, c.licence])).toEqual([
      ['folder:BigScreen-night.jpg', 'your own'],
      ['folder:trips/IMG_0042.png', 'your own'],
    ]);
    expect(found[0]?.path).toMatch(/BigScreen-night\.jpg$/u);
    expect(await own.search('desert', 5)).toEqual([]);
  });

  it('finds video clips too, marked as video, with no preview', async () => {
    const dir = await folder();
    await writeFile(join(dir, 'trips', 'mumbai-street.MOV'), 'not really a movie');
    await writeFile(join(dir, 'street-food.mp4.txt'), 'notes only, no clip');
    const own = createFolderSource({ dir });
    const found = await own.search('mumbai street', 5);
    expect(found.map((c) => [c.id, c.video])).toEqual([
      ['folder:trips/mumbai-street.MOV', true],
      ['folder:trips/IMG_0042.png', undefined],
    ]);
    const file = await own.fetch('trips/mumbai-street.MOV');
    expect(file.ok && file.value.candidate.video).toBe(true);
    expect(await own.thumbnail('trips/mumbai-street.MOV')).toBeUndefined();
  });

  it('finds nothing, without failing, when the folder does not exist', async () => {
    expect(await createFolderSource({ dir: '/no/such/folder' }).search('cinema', 3)).toEqual([]);
  });

  it('gives back pictures inside the folder only', async () => {
    const own = createFolderSource({ dir: await folder() });
    const file = await own.fetch('trips/IMG_0042.png');
    expect(file.ok && file.value.downloadedBytes).toBe(0);
    for (const bad of ['../outside.jpg', 'notes.txt', 'missing.jpg']) {
      const res = await own.fetch(bad);
      expect(!res.ok && res.error.code).toBe('BROLL_UNKNOWN');
    }
    expect(await own.thumbnail('BigScreen-night.jpg')).toMatchObject({ mimeType: 'image/jpeg' });
  });
});

describe('B-roll library', () => {
  const web = (routes: Parameters<typeof fakeHttp>[0]) =>
    createOpenverseSource({
      http: fakeHttp(routes).http,
      cacheDir: tmpdir(),
      sleep: () => Promise.resolve(),
      minIntervalMs: 0,
    });

  it("offers the user's own pictures before web ones", async () => {
    const library = createBrollLibrary({
      folder: createFolderSource({ dir: await folder() }),
      web: web(() => ({ body: JSON.stringify({ results: [openverseItem(uuid(1))] }) })),
    });
    const found = await library.search('big screen', { limit: 3 });
    expect(found.ok && found.value.map((c) => c.source)).toEqual(['folder', 'folder', 'openverse']);
  });

  it('keeps the own pictures when the web is down, and says so when there are none', async () => {
    const library = createBrollLibrary({
      folder: createFolderSource({ dir: await folder() }),
      web: web(() => undefined),
    });
    const own = await library.search('big screen', { limit: 3 });
    expect(own.ok && own.value).toHaveLength(2);
    const none = await library.search('desert', { limit: 3 });
    expect(!none.ok && none.error.code).toBe('BROLL_SEARCH_FAILED');
  });

  it('routes ids to their source and refuses unknown ones', async () => {
    const library = createBrollLibrary({ folder: createFolderSource({ dir: await folder() }) });
    const own = await library.fetch('folder:BigScreen-night.jpg', {});
    expect(own.ok).toBe(true);
    const off = await library.fetch(`openverse:${uuid(1)}`, {});
    expect(!off.ok && off.error.hint).toContain('REELSMITH_BROLL_WEB');
    const odd = await library.fetch('pexels:1', {});
    expect(!odd.ok && odd.error.code).toBe('BROLL_UNKNOWN');
  });
});
