import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashTree, lockKey, LockSchema, verifyHashes } from './lock.js';

const SHA_A = 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb';

describe('hashTree', () => {
  it('hashes every case file, leaving out the lock, .gitkeep and staging folders', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'golden-lock-'));
    mkdirSync(join(dir, 'c.s', 'stills'), { recursive: true });
    mkdirSync(join(dir, '.staging-x'));
    writeFileSync(join(dir, 'c.s', 'stills', 'cue.jpg'), 'a');
    writeFileSync(join(dir, '.staging-x', 'half.mp4'), 'b');
    writeFileSync(join(dir, 'expected.lock.json'), '{}');
    writeFileSync(join(dir, '.gitkeep'), '');

    expect(await hashTree(dir)).toEqual({ 'c.s/stills/cue.jpg': SHA_A });
  });

  it('keys a Windows-style relative path with / so Mac and Windows locks match', () => {
    expect(lockKey('c.s\\stills\\cue.jpg', '\\')).toBe('c.s/stills/cue.jpg');
    expect(lockKey('c.s/stills/cue.jpg', '/')).toBe('c.s/stills/cue.jpg');
  });
});

describe('verifyHashes', () => {
  it('names each file whose sha256 does not match the lock', () => {
    const problems = verifyHashes(
      { 'c.s/reel.mp4': SHA_A, 'c.s/report.json': SHA_A },
      {
        'c.s/reel.mp4': SHA_A,
        'c.s/report.json': 'f'.repeat(64),
      },
    );

    expect(problems).toEqual(['c.s/report.json: sha256 does not match expected.lock.json']);
  });

  it('names files the lock lists but that are missing', () => {
    expect(verifyHashes({ 'c.s/reel.mp4': SHA_A }, {})).toEqual([
      'c.s/reel.mp4: missing (listed in expected.lock.json)',
    ]);
  });
});

describe('LockSchema', () => {
  it('needs a sha256 for each file, the git commit and the date', () => {
    const lock = { version: 1, gitCommit: 'abc1234', createdAt: '2026-12-07T10:00:00.000Z' };

    expect(LockSchema.safeParse({ ...lock, files: { 'c.s/reel.mp4': SHA_A } }).success).toBe(true);
    expect(LockSchema.safeParse({ ...lock, files: { 'c.s/reel.mp4': 'nope' } }).success).toBe(
      false,
    );
  });
});
