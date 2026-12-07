import { chmod, symlink } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { ok } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

describe('analyze paths', () => {
  it('rejects a relative path with a hint', async () => {
    h = await startHarness();
    const result = await h.call('analyze', { clipPath: 'Desktop/take1.mov' });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^PATH_RELATIVE/);
    expect(result.text).toContain('hint: Use the full path');
  });

  it('returns CLIP_NOT_FOUND for a missing file', async () => {
    h = await startHarness();
    const result = await h.call('analyze', { clipPath: join(h.home, 'nope.mov') });
    expect(result.text).toMatch(/^CLIP_NOT_FOUND/);
  });

  // Windows ignores POSIX permission bits: chmod 000 does not make a file unreadable there.
  it.skipIf(process.platform === 'win32')(
    'returns CLIP_NOT_READABLE with the System Settings fix for an unreadable file',
    async () => {
      h = await startHarness();
      const clipPath = await h.clip('locked.mov');
      await chmod(clipPath, 0o000);
      const result = await h.call('analyze', { clipPath });
      await chmod(clipPath, 0o644);
      expect(result.text).toMatch(/^CLIP_NOT_READABLE/);
      expect(result.text).toContain('System Settings');
    },
  );

  it('treats symlinks, quotes, file:// URLs, spaces and non-ASCII names as the same clip', async () => {
    h = await startHarness();
    const real = await h.clip('मेरा take 1.mov');
    const link = join(h.home, 'link.mov');
    await symlink(real, link);
    const viaReal = await h.call('analyze', { clipPath: real });
    const viaLink = await h.call('analyze', { clipPath: `"${link}"` });
    const viaUrl = await h.call('analyze', { clipPath: `file://${encodeURI(real)}` });
    expect(viaLink.structured['analysisId']).toBe(viaReal.structured['analysisId']);
    expect(viaUrl.structured['analysisId']).toBe(viaReal.structured['analysisId']);
    expect(viaLink.structured['clipPath']).toBe(real);
  });

  it('writes the reel under REELSMITH_HOME whatever folder the clip is in', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const result = await h.call('render', { planId });
    expect(String(result.structured['outputPath']).startsWith(`${h.home}${sep}`)).toBe(true);
    expect(String(result.structured['outputPath'])).not.toContain(`${sep}clips${sep}`);
  });

  it('pages a transcript on request', async () => {
    h = await startHarness();
    const clipPath = await h.clip('take1.mov');
    const result = await h.call('analyze', { clipPath, transcriptPage: 3 });
    expect(result.structured).toMatchObject({ transcriptPage: 1, transcriptPages: 1 });
  });
});

describe('look', () => {
  it('rejects more than 8 times', async () => {
    h = await startHarness();
    const result = await h.call('look', { jobId: 'x', atMs: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(result.isError).toBe(true);
  });

  it('labels requested frames with time and caption word', async () => {
    h = await startHarness();
    const { planId } = await analyzedAndPlanned(h);
    const { structured } = await h.call('render', { planId });
    const result = await h.call('look', { jobId: structured['jobId'], atMs: [500, 999_999] });
    expect(result.images).toHaveLength(2);
    // 9 s clip minus the example's 0.55 s and 1.5 s cuts = 6.95 s; late times clamp to the end.
    expect(result.structured['frames']).toEqual(['0.5s "Nobody"', '6.9s']);
  });

  it('shows a caption dictionary fix in the rendered captions', async () => {
    h = await startHarness();
    const replace = [{ from: 'nobody TELLS', to: 'Wiki Club' }];
    const captions = { enabled: true, emphasis: [], overrides: [], replace };
    const { planId } = await analyzedAndPlanned(h, { captions });
    const { structured } = await h.call('render', { planId });
    // "Nobody" (0.4 s) and "tells" (0.8 s) are one caption now; "you" (1.08 s) follows.
    const result = await h.call('look', { jobId: structured['jobId'], atMs: [500, 900, 1100] });
    expect(result.structured['frames']).toEqual([
      '0.5s "Wiki Club"',
      '0.9s "Wiki Club"',
      '1.1s "you"',
    ]);
  });

  it('keeps each image under 400 KB and the reply under 2.5 MB', async () => {
    const huge = new Uint8Array(500 * 1024);
    const big = new Uint8Array(390 * 1024);
    const grabber = {
      grab: (req: { atMs: readonly number[] }) =>
        Promise.resolve(ok(req.atMs.map((atMs, i) => ({ atMs, jpeg: i === 0 ? huge : big })))),
    };
    h = await startHarness({ overrides: { grabber } });
    const { planId } = await analyzedAndPlanned(h);
    const { structured } = await h.call('render', { planId });
    const result = await h.call('look', {
      jobId: structured['jobId'],
      atMs: [0, 1, 2, 3, 4, 5, 6, 7],
    });
    const bytes = result.images.reduce(
      (sum, image) => sum + Buffer.from(image.data, 'base64').length,
      0,
    );
    expect(result.images).toHaveLength(6);
    expect(bytes).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    expect(result.text).toContain('over the 400 KB limit');
    expect(result.text).toContain('would pass 2.5 MB');
  });

  it('needs times when given only an outputPath', async () => {
    h = await startHarness();
    const clipPath = await h.clip('any.mp4');
    const result = await h.call('look', { outputPath: clipPath });
    expect(result.text).toMatch(/^LOOK_NEEDS_TIMES/);
    const withTimes = await h.call('look', { outputPath: clipPath, atMs: [0] });
    expect(withTimes.images).toHaveLength(1);
  });

  it('refuses a job that is not a finished render', async () => {
    h = await startHarness();
    const result = await h.call('look', { jobId: 'rj-unknown' });
    expect(result.text).toMatch(/^JOB_NOT_FINISHED/);
  });
});
