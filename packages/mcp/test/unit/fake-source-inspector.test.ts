import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeSourceInspector } from '../../src/adapters/fakes/fake-clip-inspector.adapter.js';
import { FAKE_VIDEO_MARK } from '../../src/adapters/fakes/fake-video-fetcher.adapter.js';

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'fake-inspector-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const inspect = (path: string) =>
  createFakeSourceInspector().inspect({
    path,
    spanMs: 10_000,
    signal: new AbortController().signal,
  });

describe('createFakeSourceInspector', () => {
  it('reads the length a placeholder download stands for', async () => {
    const path = join(dir, 'a.mp4');
    await writeFile(path, `${FAKE_VIDEO_MARK}343000`);
    const r = await inspect(path);
    expect(r.ok && r.value.durationMs).toBe(343_000);
  });

  it('reads only the start of a big file and still finds the mark', async () => {
    const path = join(dir, 'big.mp4');
    await writeFile(path, `${FAKE_VIDEO_MARK}5000${' '.repeat(1_000_000)}`);
    const r = await inspect(path);
    expect(r.ok && r.value.durationMs).toBe(5000);
  });

  it('falls back to the old answer when the mark has no number', async () => {
    const path = join(dir, 'bad.mp4');
    await writeFile(path, `${FAKE_VIDEO_MARK}soon`);
    const r = await inspect(path);
    expect(r.ok && r.value.durationMs).toBe(8000);
  });

  it('falls back for a missing file or a plain one', async () => {
    const plain = join(dir, 'plain.mp4');
    await writeFile(plain, 'hello');
    const a = await inspect(plain);
    const b = await inspect(join(dir, 'nope.mp4'));
    expect(a.ok && a.value.durationMs).toBe(8000);
    expect(b.ok && b.value.durationMs).toBe(8000);
  });
});
