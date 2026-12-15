import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFsWorkStore } from '../../src/adapters/fs-work-store.adapter.js';
import {
  createFakeGrayFrames,
  type FakeGrayFrames,
} from '../../src/adapters/fakes/fake-gray-frames.adapter.js';
import { longTalkAnalyzer } from '../clip-analysis.js';
import { analyzedAndPlanned, startHarness, untilDone, type Harness } from '../harness.js';
import { burnedCaptionFrame } from '../support/text-frames.js';

let h: Harness;
let frames: FakeGrayFrames;

afterEach(async () => {
  await h.close();
});

const codes = (out: { structured: Record<string, unknown> }): string[] =>
  ((out.structured['warnings'] ?? []) as { code: string }[]).map((w) => w.code);

/** A source with subtitles burned into the lower third. */
async function captioned(over: Parameters<typeof startHarness>[0] = {}): Promise<void> {
  frames = createFakeGrayFrames(({ index }) => burnedCaptionFrame(index));
  h = await startHarness({ ...over, overrides: { grayFrames: frames, ...over.overrides } });
}

describe('SOURCE_HAS_CAPTIONS', () => {
  it('plan_edit warns, saves the check beside the analysis and does not sample twice', async () => {
    await captioned();
    const { clipPath, analysisId } = await analyzedAndPlanned(h);
    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(planned.isError).toBe(false);
    expect(codes(planned)).toContain('SOURCE_HAS_CAPTIONS');
    expect(planned.text).toContain('already has subtitles burned into the picture');
    expect(planned.text).toContain('set_captions_enabled {enabled:false}');
    expect(existsSync(join(h.home, '.work', analysisId, 'burned-captions.json'))).toBe(true);
    expect(frames.calls).toHaveLength(1);
  });

  it('goes away once revise turns captions off', async () => {
    await captioned();
    const { planId } = await analyzedAndPlanned(h);
    const off = await h.call('revise', {
      planId,
      commands: [{ op: 'set_captions_enabled', enabled: false }],
    });
    expect(off.isError).toBe(false);
    expect(codes(off)).not.toContain('SOURCE_HAS_CAPTIONS');
  });

  it('clip_to_plan warns on the clip it plans', async () => {
    await captioned({ overrides: { analyzer: await longTalkAnalyzer() } });
    const clipPath = await h.clip('podcast.mov');
    let analyzed = await h.call('analyze', { clipPath });
    if (analyzed.structured['analysisId'] === undefined) {
      await untilDone(h, analyzed.structured['jobId']);
      analyzed = await h.call('analyze', { clipPath });
    }
    const analysisId = String(analyzed.structured['analysisId']);
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 1 });
    const clipId = (found.structured['clips'] as { id: string }[])[0]?.id ?? '';
    const planned = await h.call('clip_to_plan', { analysisId, clipId, title: 'Stores fail' });
    expect(planned.isError).toBe(false);
    expect(planned.text).toContain('SOURCE_HAS_CAPTIONS');
  });

  it('plan_edit still saves the plan when the check cannot save its result', async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-burned-')));
    const real = createFsWorkStore(home);
    const work = { ...real, saveBurnedCaptions: () => Promise.reject(new Error('EPERM')) };
    await captioned({ home, overrides: { work } });
    try {
      const { planId } = await analyzedAndPlanned(h);
      expect(planId).toMatch(/^pl-/u);
      expect(h.logs.join('\n')).toContain('burned-in caption check failed');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('stays quiet on a source without burned captions', async () => {
    h = await startHarness();
    const { clipPath, analysisId } = await analyzedAndPlanned(h);
    const planned = await h.call('plan_edit', { plan: h.plan(clipPath, analysisId) });
    expect(codes(planned)).not.toContain('SOURCE_HAS_CAPTIONS');
  });
});
