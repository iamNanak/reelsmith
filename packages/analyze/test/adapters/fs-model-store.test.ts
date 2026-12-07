import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFsModelStore } from '../../src/adapters/fs-model-store.adapter.js';
import type { ModelEntry } from '../../src/domain/model-catalog.js';

const content = Buffer.from('pretend model weights');

function entry(changes: Partial<ModelEntry> = {}): ModelEntry {
  return {
    id: 'tiny-test',
    kind: 'whisper',
    file: 'ggml-tiny-test.bin',
    sizeBytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
    url: 'https://example.invalid/ggml-tiny-test.bin',
    license: 'MIT',
    ...changes,
  };
}

let dir: string;
let second: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reelsmith-models-'));
  second = await mkdtemp(join(tmpdir(), 'reelsmith-models-b-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(second, { recursive: true, force: true });
});

describe('FsModelStore', () => {
  it('returns MODEL_MISSING with a download command and size when the file is absent', async () => {
    const store = createFsModelStore({ dirs: [dir], catalog: [entry()] });
    const result = await store.locate('tiny-test');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('MODEL_MISSING');
      expect(result.error.hint).toMatch(/curl(\.exe)? -L --fail/);
      expect(result.error.hint).toContain(join(dir, 'ggml-tiny-test.bin'));
      expect(result.error.message).toContain('0 MB');
    }
  });

  it('returns MODEL_MISSING for an id not in the catalog', async () => {
    const result = await createFsModelStore({ dirs: [dir], catalog: [] }).locate('nope');
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
  });

  it('rejects a file of the wrong size (an interrupted download)', async () => {
    await writeFile(join(dir, 'ggml-tiny-test.bin'), content.subarray(0, 5));
    const result = await createFsModelStore({ dirs: [dir], catalog: [entry()] }).locate(
      'tiny-test',
    );
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
    expect(!result.ok && result.error.message).toMatch(/size/);
  });

  it('rejects a file with the right size but the wrong hash', async () => {
    await writeFile(join(dir, 'ggml-tiny-test.bin'), Buffer.from('pretend model weightZ'));
    const result = await createFsModelStore({ dirs: [dir], catalog: [entry()] }).locate(
      'tiny-test',
    );
    expect(!result.ok && result.error.code).toBe('MODEL_MISSING');
    expect(!result.ok && result.error.message).toMatch(/checksum/);
  });

  it('finds a good model in a later directory and remembers the check in a sidecar', async () => {
    await writeFile(join(second, 'ggml-tiny-test.bin'), content);
    const store = createFsModelStore({ dirs: [dir, second], catalog: [entry()] });
    const result = await store.locate('tiny-test');
    expect(result).toEqual({ ok: true, value: join(second, 'ggml-tiny-test.bin') });
    expect(await readdir(second)).toContain('ggml-tiny-test.bin.verified.json');
  });

  it('trusts the sidecar on later runs and re-checks when the file changes', async () => {
    const path = join(dir, 'ggml-tiny-test.bin');
    await writeFile(path, content);
    expect(
      (await createFsModelStore({ dirs: [dir], catalog: [entry()] }).locate('tiny-test')).ok,
    ).toBe(true);
    await writeFile(path, Buffer.from('pretend model weightZ'));
    const again = await createFsModelStore({ dirs: [dir], catalog: [entry()] }).locate('tiny-test');
    expect(!again.ok && again.error.code).toBe('MODEL_MISSING');
  });
});
