import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approveCases, approvableCases, diffCase, newestRun } from './approve-files.js';
import { LOCK_FILE, LockSchema } from './lock.js';

const CASE = 'talking-head-01.billboard-fixture';
const check = (name: string, status: string) => ({ name, status, detail: '', metrics: {} });

function makeRun(checks = [check('ssim', 'fail'), check('loudness', 'pass')]) {
  const root = mkdtempSync(join(tmpdir(), 'golden-approve-'));
  const run = join(root, 'output', '20261207-100000');
  mkdirSync(join(run, CASE, 'stills'), { recursive: true });
  for (const name of ['reel.mp4', 'report.json', 'analysis.json', 'person-mask.mkv'])
    writeFileSync(join(run, CASE, name), `new ${name}`);
  writeFileSync(join(run, CASE, 'stills', 'cue.jpg'), 'new still');
  writeFileSync(join(run, 'report.json'), JSON.stringify({ clips: [{ clip: CASE, checks }] }));
  const expectedDir = join(root, 'expected');
  mkdirSync(expectedDir);
  return { root, run, expectedDir };
}

const stamp = { gitCommit: 'abc1234', now: new Date('2026-12-07T10:00:00Z') };

describe('newestRun', () => {
  it('picks the newest run folder that has a report', () => {
    const { root, run } = makeRun();
    mkdirSync(join(root, 'output', '20261207-110000'));

    expect(newestRun(join(root, 'output'))).toBe(run);
  });
});

describe('approvableCases', () => {
  it('allows failed reference comparisons, which approving is meant to update', () => {
    const { run } = makeRun();

    expect(approvableCases(run, undefined)).toEqual({ ok: true, value: [CASE] });
  });

  it('refuses a case whose own checks failed', () => {
    const { run } = makeRun([check('loudness', 'fail')]);

    expect(approvableCases(run, undefined)).toEqual({
      ok: false,
      error: `${CASE} failed loudness; fix it and run again before approving`,
    });
  });
});

describe('diffCase', () => {
  it('lists new, changed and unchanged files', async () => {
    const { run, expectedDir } = makeRun();
    mkdirSync(join(expectedDir, CASE));
    writeFileSync(join(expectedDir, CASE, 'report.json'), 'new report.json');
    writeFileSync(join(expectedDir, CASE, 'reel.mp4'), 'old reel');

    const diff = await diffCase(join(run, CASE), join(expectedDir, CASE));

    expect(diff).toContainEqual({ file: 'reel.mp4', change: 'changed' });
    expect(diff).toContainEqual({ file: 'report.json', change: 'same' });
    expect(diff).toContainEqual({ file: 'stills/cue.jpg', change: 'new' });
  });
});

describe('approveCases', () => {
  it('replaces the case folder and writes the lock with a sha256 per file', async () => {
    const { run, expectedDir } = makeRun();
    mkdirSync(join(expectedDir, CASE));
    writeFileSync(join(expectedDir, CASE, 'stale.jpg'), 'old');

    await approveCases([CASE], { run, expectedDir, ...stamp });

    expect(readFileSync(join(expectedDir, CASE, 'reel.mp4'), 'utf8')).toBe('new reel.mp4');
    expect(existsSync(join(expectedDir, CASE, 'stale.jpg'))).toBe(false);
    const lock = LockSchema.parse(JSON.parse(readFileSync(join(expectedDir, LOCK_FILE), 'utf8')));
    expect(lock).toMatchObject({ gitCommit: 'abc1234', createdAt: '2026-12-07T10:00:00.000Z' });
    expect(Object.keys(lock.files)).toContain(`${CASE}/stills/cue.jpg`);
  });

  it('leaves no partial files when it is interrupted while copying', async () => {
    const { run, expectedDir } = makeRun();
    mkdirSync(join(expectedDir, CASE));
    writeFileSync(join(expectedDir, CASE, 'reel.mp4'), 'old reel');
    let copies = 0;
    const flaky = async (from: string, to: string) => {
      copies += 1;
      if (copies === 3) throw new Error('disk full');
      await copyFile(from, to);
    };

    await expect(approveCases([CASE], { run, expectedDir, ...stamp, copy: flaky })).rejects.toThrow(
      'disk full',
    );

    expect(readdirSync(expectedDir)).toEqual([CASE]);
    expect(readdirSync(join(expectedDir, CASE))).toEqual(['reel.mp4']);
    expect(readFileSync(join(expectedDir, CASE, 'reel.mp4'), 'utf8')).toBe('old reel');
  });
});
