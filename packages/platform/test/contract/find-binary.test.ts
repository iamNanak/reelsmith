import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBinary } from '@reelsmith/platform';

const WINDOWS = process.platform === 'win32';
/** On Windows a bare program name means `<name>.exe`. */
const exe = (name: string): string => (WINDOWS ? `${name}.exe` : name);

describe('findBinary', () => {
  let first = '';
  let second = '';

  beforeAll(async () => {
    first = await mkdtemp(join(tmpdir(), 'reelsmith-bin-a-'));
    second = await mkdtemp(join(tmpdir(), 'reelsmith-bin-b-'));
    await writeFile(join(first, exe('tool')), '#!/bin/sh\n', { mode: 0o644 });
    await writeFile(join(second, exe('tool')), '#!/bin/sh\n', { mode: 0o755 });
    await writeFile(join(first, exe('early')), '#!/bin/sh\n', { mode: 0o755 });
    await writeFile(join(second, exe('early')), '#!/bin/sh\n', { mode: 0o755 });
  });
  afterAll(async () => {
    await rm(first, { recursive: true });
    await rm(second, { recursive: true });
  });

  it('returns the first executable match on PATH', async () => {
    const env = { PATH: `${first}${delimiter}${second}` };
    expect(await findBinary('early', env)).toBe(join(first, exe('early')));
  });

  // Windows has no execute permission bit: every file counts as executable.
  it.skipIf(WINDOWS)('skips files that are not executable', async () => {
    const env = { PATH: `${first}${delimiter}${second}` };
    expect(await findBinary('tool', env)).toBe(join(second, 'tool'));
  });

  it('skips directories', async () => {
    expect(await findBinary('bin', { PATH: '/' })).toBeUndefined();
  });

  it.runIf(WINDOWS)('reads PATH whatever its spelling (Windows env keys are "Path")', async () => {
    expect(await findBinary('early', { Path: `${first};${second}` })).toBe(
      join(first, 'early.exe'),
    );
  });

  it('returns undefined when the binary is nowhere', async () => {
    expect(await findBinary('reelsmith-no-such-binary', { PATH: first })).toBeUndefined();
  });

  it('accepts an absolute path to an executable', async () => {
    const tool = join(second, exe('tool'));
    expect(await findBinary(tool, { PATH: '' })).toBe(tool);
  });

  it('uses process.env when no env is given', async () => {
    expect(await findBinary('node')).toMatch(/[\\/]node(\.exe)?$/i);
  });
});
