import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCK_FILE } from './lock.js';
import { assetName, packRelease, syncExpected } from './sync-files.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const CASE = 'talking-head-01.billboard';
const PRIVATE = 'low-light-01.billboard';

function release(files: Record<string, string>, lockFiles = files): Map<string, Buffer> {
  const lock = {
    version: 1,
    gitCommit: 'abc1234',
    createdAt: '2026-12-07T10:00:00.000Z',
    files: Object.fromEntries(Object.entries(lockFiles).map(([path, text]) => [path, sha(text)])),
  };
  const assets = new Map([[LOCK_FILE, Buffer.from(JSON.stringify(lock))]]);
  for (const [path, text] of Object.entries(files)) assets.set(assetName(path), Buffer.from(text));
  return assets;
}

function download(assets: Map<string, Buffer>) {
  return (name: string) => {
    const bytes = assets.get(name);
    return bytes === undefined
      ? Promise.reject(new Error(`${name}: HTTP 404`))
      : Promise.resolve(bytes);
  };
}

const shareable = (caseId: string) => caseId !== PRIVATE;

describe('assetName', () => {
  it('flattens a path, because release assets cannot have folders', () => {
    expect(assetName(`${CASE}/stills/cue.jpg`)).toBe(`${CASE}__stills__cue.jpg`);
  });
});

describe('syncExpected', () => {
  it('writes every verified file and the lock', async () => {
    const expectedDir = mkdtempSync(join(tmpdir(), 'golden-sync-'));
    const assets = release({ [`${CASE}/reel.mp4`]: 'reel', [`${CASE}/stills/cue.jpg`]: 'still' });

    const synced = await syncExpected({ expectedDir, download: download(assets), shareable });

    expect(synced).toEqual({ ok: true, value: 2 });
    expect(readFileSync(join(expectedDir, CASE, 'stills', 'cue.jpg'), 'utf8')).toBe('still');
    expect(readdirSync(expectedDir).sort()).toEqual([LOCK_FILE, CASE]);
  });

  it('stops and names the file when a sha256 does not match, writing nothing', async () => {
    const expectedDir = mkdtempSync(join(tmpdir(), 'golden-sync-'));
    const assets = release(
      { [`${CASE}/reel.mp4`]: 'tampered', [`${CASE}/report.json`]: '{}' },
      { [`${CASE}/reel.mp4`]: 'reel', [`${CASE}/report.json`]: '{}' },
    );

    const synced = await syncExpected({ expectedDir, download: download(assets), shareable });

    expect(synced).toEqual({
      ok: false,
      error: `${CASE}/reel.mp4: sha256 does not match ${LOCK_FILE}; nothing was written`,
    });
    expect(readdirSync(expectedDir)).toEqual([]);
  });

  it('skips cases whose clip may not be re-shared', async () => {
    const expectedDir = mkdtempSync(join(tmpdir(), 'golden-sync-'));
    const assets = release({ [`${CASE}/reel.mp4`]: 'reel', [`${PRIVATE}/reel.mp4`]: 'x' });

    const synced = await syncExpected({ expectedDir, download: download(assets), shareable });

    expect(synced).toEqual({ ok: true, value: 1 });
  });
});

describe('packRelease', () => {
  it('flattens only re-shareable cases and writes a matching lock', async () => {
    const expectedDir = mkdtempSync(join(tmpdir(), 'golden-pack-'));
    const out = mkdtempSync(join(tmpdir(), 'golden-pack-out-'));
    for (const id of [CASE, PRIVATE]) {
      mkdirSync(join(expectedDir, id));
      writeFileSync(join(expectedDir, id, 'reel.mp4'), id);
    }

    writeFileSync(
      join(expectedDir, LOCK_FILE),
      JSON.stringify({
        version: 1,
        gitCommit: 'abc1234',
        createdAt: '2026-12-07T10:00:00.000Z',
        files: {},
      }),
    );

    expect(await packRelease({ expectedDir, outDir: out, shareable })).toBe(1);
    expect(readdirSync(out).sort()).toEqual([LOCK_FILE, `${CASE}__reel.mp4`]);
    const lock = JSON.parse(readFileSync(join(out, LOCK_FILE), 'utf8')) as Record<string, unknown>;
    expect(lock).toMatchObject({
      gitCommit: 'abc1234',
      files: { [`${CASE}/reel.mp4`]: sha(CASE) },
    });
  });

  it('refuses to pack without an approved lock', async () => {
    const expectedDir = mkdtempSync(join(tmpdir(), 'golden-pack-'));

    await expect(
      packRelease({ expectedDir, outDir: join(expectedDir, 'out'), shareable }),
    ).rejects.toThrow(`no ${LOCK_FILE}`);
  });
});
