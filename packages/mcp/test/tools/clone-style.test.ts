import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
});

afterEach(async () => {
  await h.close();
});

async function reels(count: number): Promise<string[]> {
  return Promise.all(Array.from({ length: count }, (_, i) => h.clip(`reel-${String(i)}.mp4`)));
}

describe('clone_style', () => {
  it('learns a profile from local reels, saves it, and plans can use it', async () => {
    const files = await reels(3);
    let result = await h.call('clone_style', { files, name: "Ali's reels" });
    if (result.structured['profile'] === undefined) {
      await untilDone(h, result.structured['jobId']);
      result = await h.call('clone_style', { files, name: "Ali's reels" });
    }
    expect(result.isError).toBe(false);
    expect(result.structured['profile']).toMatchObject({ id: 'ali-s-reels', reels: 3 });
    expect(result.text).toContain('cuts: 24.0 per minute');
    expect(existsSync(join(h.home, '.work', 'styles', 'ali-s-reels.json'))).toBe(true);

    const assets = await h.call('list_assets', {});
    expect(assets.structured['profiles']).toEqual(['ali-s-reels']);
    const { planId } = await analyzedAndPlanned(h, {
      style: { id: 'billboard', slots: {}, profileId: 'ali-s-reels' },
    });
    expect(planId).toMatch(/^pl-/);
  });

  it('asking again with the same files is the same job', async () => {
    const files = await reels(3);
    const first = await h.call('clone_style', { files, name: 'Mine', profileId: 'mine' });
    await untilDone(h, first.structured['jobId'] ?? 'none');
    const second = await h.call('clone_style', { files, name: 'Mine', profileId: 'mine' });
    expect(second.structured['profile']).toMatchObject({ id: 'mine' });
  });

  it('refuses links: nothing is ever downloaded', async () => {
    const files = [...(await reels(2)), 'https://www.instagram.com/reel/abc'];
    const result = await h.call('clone_style', { files, name: 'x' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('CLONE_LOCAL_ONLY');
  });

  it('reports a missing file at once, and too few reels as a failed job', async () => {
    const missing = await h.call('clone_style', { files: ['/no/such/reel.mp4'], name: 'x' });
    expect(missing.text).toContain('CLIP_NOT_FOUND');
    const few = await h.call('clone_style', { files: await reels(2), name: 'few' });
    const done =
      few.structured['state'] === 'failed' ? few : await untilDone(h, few.structured['jobId']);
    expect(done.isError).toBe(true);
    expect(done.text).toContain('NEED_3_TO_5_REELS');
  });
});
