import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBinary } from '@reelsmith/platform';

describe('findBinary', () => {
  let first = '';
  let second = '';

  beforeAll(async () => {
    first = await mkdtemp(join(tmpdir(), 'reelsmith-bin-a-'));
    second = await mkdtemp(join(tmpdir(), 'reelsmith-bin-b-'));
    await writeFile(join(first, 'tool'), '#!/bin/sh\n', { mode: 0o644 });
    await writeFile(join(second, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
    await writeFile(join(first, 'early'), '#!/bin/sh\n', { mode: 0o755 });
    await writeFile(join(second, 'early'), '#!/bin/sh\n', { mode: 0o755 });
  });
  afterAll(async () => {
    await rm(first, { recursive: true });
    await rm(second, { recursive: true });
  });

  it('returns the first executable match on PATH', async () => {
    const env = { PATH: `${first}:${second}` };
    expect(await findBinary('early', env)).toBe(join(first, 'early'));
  });

  it('skips files that are not executable', async () => {
    const env = { PATH: `${first}:${second}` };
    expect(await findBinary('tool', env)).toBe(join(second, 'tool'));
  });

  it('skips directories', async () => {
    expect(await findBinary('bin', { PATH: '/' })).toBeUndefined();
  });

  it('returns undefined when the binary is nowhere', async () => {
    expect(await findBinary('reelsmith-no-such-binary', { PATH: first })).toBeUndefined();
  });

  it('accepts an absolute path to an executable', async () => {
    expect(await findBinary(join(second, 'tool'), { PATH: '' })).toBe(join(second, 'tool'));
  });

  it('uses process.env when no env is given', async () => {
    expect(await findBinary('sh')).toMatch(/\/sh$/);
  });
});
