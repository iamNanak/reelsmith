import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldenDir } from '../manifest.js';
import { parseApproveArgs, parseRunArgs, runName } from './options.js';

describe('parseRunArgs', () => {
  it('defaults to the smoke set, auto mode and the golden folders', () => {
    expect(parseRunArgs([])).toEqual({
      ok: true,
      value: {
        set: 'smoke',
        clip: undefined,
        style: undefined,
        mode: 'auto',
        expectedDir: join(goldenDir, 'expected'),
        outputDir: join(goldenDir, 'output'),
      },
    });
  });

  it('reads the set, clip, style, mode and folders', () => {
    const parsed = parseRunArgs(
      ['--set', 'all', '--clip', 'talking-head-01', '--style', 'billboard', '--fresh'].concat([
        '--expected',
        '/tmp/e',
        '--out',
        '/tmp/o',
      ]),
    );

    expect(parsed.ok && parsed.value).toEqual({
      set: 'all',
      clip: 'talking-head-01',
      style: 'billboard',
      mode: 'fresh',
      // resolve() gives a drive-letter path on Windows.
      expectedDir: resolve('/tmp/e'),
      outputDir: resolve('/tmp/o'),
    });
  });

  it('refuses --pinned with --fresh and an unknown set', () => {
    expect(parseRunArgs(['--pinned', '--fresh']).ok).toBe(false);
    expect(parseRunArgs(['--set', 'big']).ok).toBe(false);
  });

  it('refuses unknown flags with the usage', () => {
    const parsed = parseRunArgs(['--colour']);

    expect(parsed.ok ? '' : parsed.error).toContain('usage: pnpm golden:run');
  });
});

describe('runName', () => {
  it('is a sortable UTC timestamp, the name approve uses to find the newest run', () => {
    expect(runName(new Date('2026-12-07T09:16:22.512Z'))).toBe('20261207-091622');
  });
});

describe('parseApproveArgs', () => {
  it('is a dry run without --yes, and the run defaults to the newest one', () => {
    expect(parseApproveArgs(['--clip', 'talking-head-01'])).toEqual({
      ok: true,
      value: {
        clip: 'talking-head-01',
        yes: false,
        run: undefined,
        expectedDir: join(goldenDir, 'expected'),
        outputDir: join(goldenDir, 'output'),
      },
    });
  });

  it('reads --yes, --run and --expected', () => {
    const parsed = parseApproveArgs(['--yes', '--run', '/tmp/o/r1', '--expected', '/tmp/e']);

    expect(parsed.ok && parsed.value).toMatchObject({
      yes: true,
      run: resolve('/tmp/o/r1'),
      expectedDir: resolve('/tmp/e'),
    });
  });
});
