import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFsWorkStore } from '../../src/adapters/fs-work-store.adapter.js';
import type { WorkStore } from '../../src/ports/work-store.port.js';

let home: string;
let outside: string;
let work: WorkStore;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-text-')));
  outside = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-outside-')));
  work = createFsWorkStore(home);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe('WorkStore.writeReelText', () => {
  it('writes UTF-8 without a BOM and overwrites with the same bytes', async () => {
    const path = join(home, 'take1.srt');
    const text = '1\r\n00:00:00,000 --> 00:00:01,000\r\nनमस्ते 🎬\r\n';
    expect((await work.writeReelText(path, text)).ok).toBe(true);
    const first = await readFile(path);
    expect(first.subarray(0, 3)).not.toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(first.toString('utf8')).toBe(text);
    await work.writeReelText(path, text);
    expect(await readFile(path)).toEqual(first);
    expect(await readdir(home)).toEqual(['take1.srt']);
  });

  it('refuses a path outside REELSMITH_HOME with an error and writes nothing', async () => {
    const result = await work.writeReelText(join(outside, 'x.srt'), 'hi');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PATH_OUTSIDE_HOME');
    expect(await readdir(outside)).toEqual([]);
  });
});
