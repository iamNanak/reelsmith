import { mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFsDraftStore } from '../../src/adapters/fs-draft-store.adapter.js';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-drafts-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const META = { mime: 'audio/mp4; codecs="mp4a.40.2"', primingSec: 0.044 };

describe('fs DraftStore', () => {
  it('lists nothing before the folder exists, and makes it on the first meta write', async () => {
    const store = createFsDraftStore(join(root, 'drafts'));
    expect(await store.list()).toEqual([]);
    expect(await store.readMeta('a-1.m4a')).toBeUndefined();
    await store.writeMeta('a-1.m4a', META);
    expect(await store.readMeta('a-1.m4a')).toEqual(META);
    expect((await store.list()).map((f) => f.name)).toEqual(['a-1.m4a.json']);
  });

  it('makes the folder when asked, so a renderer can write into it', async () => {
    const store = createFsDraftStore(join(root, 'drafts'));
    await store.ready();
    await writeFile(store.pathOf('v-2.mp4.part'), 'x');
    expect((await store.list()).map((f) => f.name)).toEqual(['v-2.mp4.part']);
  });

  it('touches a draft and its meta, and removes files', async () => {
    const store = createFsDraftStore(root);
    await writeFile(store.pathOf('v-1.mp4'), 'x');
    await store.writeMeta('v-1.mp4', META);
    const old = new Date(1_000_000);
    await utimes(store.pathOf('v-1.mp4'), old, old);
    await store.touch('v-1.mp4');
    const touched = (await store.list()).find((f) => f.name === 'v-1.mp4');
    expect(touched?.mtimeMs).toBeGreaterThan(1_000_000_000);
    expect(await store.exists('v-1.mp4')).toBe(true);
    await store.remove('v-1.mp4');
    await store.remove('v-1.mp4');
    expect(await store.exists('v-1.mp4')).toBe(false);
  });
});
