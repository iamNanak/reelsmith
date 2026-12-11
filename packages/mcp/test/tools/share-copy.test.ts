import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { engineError, err } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeShareCopier } from '../../src/adapters/fakes/fake-share-copier.adapter.js';
import type { ShareCopier } from '../../src/ports/share-copier.port.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

async function renderDone(over: Record<string, unknown> = {}) {
  const { planId } = await analyzedAndPlanned(h, over);
  const started = await h.call('render', { planId });
  return untilDone(h, started.structured['jobId']);
}

// Each test runs a whole fake analyze, plan and render: over 5 s on a slow Windows runner.
describe('share copies', { timeout: 30_000 }, () => {
  it('says the reel itself is small enough to share', async () => {
    h = await startHarness();
    const done = await renderDone();
    expect(done.text).toContain('share: the reel itself is under 28 MB, share it as is');
    expect(done.structured['shareOutputPath']).toBe(done.structured['outputPath']);
  });

  it('points at the share copy beside a big reel', async () => {
    const copier = createFakeShareCopier((_reel, sharePath) => ({ kind: 'made', path: sharePath }));
    h = await startHarness({ overrides: { shareCopier: copier } });
    const done = await renderDone();
    const outputPath = String(done.structured['outputPath']);
    const sharePath = outputPath.replace(/\.mp4$/, ' share.mp4');
    expect(copier.calls).toEqual([outputPath]);
    expect(done.structured['shareOutputPath']).toBe(sharePath);
    expect(done.text).toContain(`share copy (under 28 MB, for chat apps and mail): ${sharePath}`);
  });

  it('makes one per canvas, named after each canvas file', async () => {
    const copier = createFakeShareCopier((_reel, sharePath) => ({ kind: 'made', path: sharePath }));
    h = await startHarness({ overrides: { shareCopier: copier } });
    const done = await renderDone({ canvases: ['9:16', '16:9'] });
    expect(copier.calls).toHaveLength(2);
    expect(done.text).toMatch(/share copy 9:16 .*take-\d+ share\.mp4/);
    expect(done.text).toMatch(/share copy 16:9 .*take-\d+ 16x9 share\.mp4/);
  });

  it('keeps the render and passes on the warning when no copy could be made', async () => {
    const issue = {
      severity: 'warning' as const,
      code: 'SHARE_COPY_TOO_BIG',
      path: '',
      message: 'The encoder could not fit a share copy under 28.0 MB.',
      hint: 'Share the reel itself, or cut it shorter.',
    };
    const copier = createFakeShareCopier(() => ({ kind: 'skipped', issue }));
    h = await startHarness({ overrides: { shareCopier: copier } });
    const done = await renderDone();
    expect(done.structured['state']).toBe('succeeded');
    expect(done.structured['shareOutputPath']).toBeUndefined();
    expect(done.text).toContain('SHARE_COPY_TOO_BIG');
  });

  it('fails as ABORTED and removes the share part when the copy is cancelled', async () => {
    let home = '';
    const copier: ShareCopier = {
      make: async (req) => {
        await writeFile(`${req.sharePath}.part`, 'half');
        home = req.sharePath;
        return err(engineError('ABORTED', 'Render was cancelled.'));
      },
    };
    h = await startHarness({ overrides: { shareCopier: copier } });
    const done = await renderDone();
    expect(done.structured).toMatchObject({ state: 'failed', error: { code: 'ABORTED' } });
    expect(home).not.toBe('');
    expect(existsSync(`${home}.part`)).toBe(false);
  });

  it('never names a new reel beside an old share copy', async () => {
    h = await startHarness();
    const { planId, clipPath } = await analyzedAndPlanned(h);
    const stem = basename(clipPath, '.mov');
    await writeFile(join(h.home, `${stem} share.mp4`), 'old');
    const started = await h.call('render', { planId });
    const done = await untilDone(h, started.structured['jobId']);
    expect(done.structured['outputPath']).toBe(join(h.home, `${stem} (2).mp4`));
  });
});
