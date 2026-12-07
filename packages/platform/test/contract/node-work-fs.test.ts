import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeWorkFs } from '@reelsmith/platform';

/** Windows ignores POSIX permission bits, so chmod cannot make a file or folder unusable. */
const NO_POSIX_MODES = process.platform === 'win32';

const fs = createNodeWorkFs();
let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reelsmith-workfs-'));
});
afterEach(async () => {
  await chmod(dir, 0o755);
  await rm(dir, { recursive: true, force: true });
});

describe('writeFileAtomic', () => {
  it('writes text and bytes', async () => {
    await fs.writeFileAtomic(join(dir, 'a.json'), '{"x":1}');
    await fs.writeFileAtomic(join(dir, 'b.bin'), new Uint8Array([1, 2, 3]));
    expect(await readFile(join(dir, 'a.json'), 'utf8')).toBe('{"x":1}');
    expect([...(await readFile(join(dir, 'b.bin')))]).toEqual([1, 2, 3]);
  });

  it('replaces an existing file and leaves no temp files behind', async () => {
    const path = join(dir, 'plan.json');
    await writeFile(path, 'old');
    await fs.writeFileAtomic(path, 'new');
    expect(await readFile(path, 'utf8')).toBe('new');
    expect(await readdir(dir)).toEqual(['plan.json']);
  });

  it.skipIf(NO_POSIX_MODES)('keeps the old file and cleans up when the write fails', async () => {
    const path = join(dir, 'plan.json');
    await writeFile(path, 'old');
    await chmod(dir, 0o555);
    await expect(fs.writeFileAtomic(path, 'new')).rejects.toThrow();
    await chmod(dir, 0o755);
    expect(await readFile(path, 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(['plan.json']);
  });

  it('handles paths with spaces and non-ASCII', async () => {
    const path = join(dir, 'clip é 日本.json');
    await fs.writeFileAtomic(path, 'ok');
    expect(await readFile(path, 'utf8')).toBe('ok');
  });
});

describe('readText', () => {
  it('reads a UTF-8 file', async () => {
    await writeFile(join(dir, 't.txt'), 'héllo');
    expect(await fs.readText(join(dir, 't.txt'))).toEqual({ ok: true, value: 'héllo' });
  });

  it('returns FILE_NOT_FOUND for a missing file', async () => {
    const result = await fs.readText(join(dir, 'missing.txt'));
    expect(result).toMatchObject({ ok: false, error: { code: 'FILE_NOT_FOUND' } });
  });

  it('returns FILE_NOT_READABLE for a directory', async () => {
    await mkdir(join(dir, 'sub'));
    const result = await fs.readText(join(dir, 'sub'));
    expect(result).toMatchObject({ ok: false, error: { code: 'FILE_NOT_READABLE' } });
  });

  it.skipIf(NO_POSIX_MODES)('returns FILE_NOT_READABLE without read permission', async () => {
    const path = join(dir, 'secret.txt');
    await writeFile(path, 'x', { mode: 0o000 });
    const result = await fs.readText(path);
    expect(result).toMatchObject({ ok: false, error: { code: 'FILE_NOT_READABLE' } });
  });
});

describe('the other operations', () => {
  it('reports free bytes for a directory', async () => {
    expect(await fs.freeBytes(dir)).toBeGreaterThan(0);
  });

  it('exists is true for files and directories, false otherwise', async () => {
    await writeFile(join(dir, 'f'), '');
    expect(await fs.exists(join(dir, 'f'))).toBe(true);
    expect(await fs.exists(dir)).toBe(true);
    expect(await fs.exists(join(dir, 'nope'))).toBe(false);
  });

  it('remove deletes files and directories and ignores missing paths', async () => {
    await mkdir(join(dir, 'work', 'deep'), { recursive: true });
    await writeFile(join(dir, 'work', 'deep', 'f'), 'x');
    await fs.remove(join(dir, 'work'));
    await fs.remove(join(dir, 'never-existed'));
    expect(await readdir(dir)).toEqual([]);
  });

  it('list returns sorted entry names, and [] for a missing directory', async () => {
    await writeFile(join(dir, 'b.mp4'), '');
    await writeFile(join(dir, 'a.mp4'), '');
    await mkdir(join(dir, 'c'));
    expect(await fs.list(dir)).toEqual(['a.mp4', 'b.mp4', 'c']);
    expect(await fs.list(join(dir, 'missing'))).toEqual([]);
  });

  it('ensureDir creates nested directories and is idempotent', async () => {
    const nested = join(dir, 'x', 'y', 'z');
    await fs.ensureDir(nested);
    await fs.ensureDir(nested);
    expect(await fs.exists(nested)).toBe(true);
  });
});
