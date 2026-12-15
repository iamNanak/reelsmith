import { describe, expect, it } from 'vitest';
import { ok, type Analysis, type EditPlan } from '@reelsmith/schema';
import { createFakeGrayFrames } from '../../src/adapters/fakes/fake-gray-frames.adapter.js';
import {
  burnedCaptionsCheck,
  type BurnedCaptionsDeps,
} from '../../src/application/burned-captions-check.js';
import type { SavedBurnedCaptions } from '../../src/domain/burned-captions.js';
import type { Box } from '../../src/domain/safe-zones.js';
import type { LogFields } from '../../src/ports/logger.port.js';
import { exampleAnalysis, examplePlanJson } from '../fixtures.js';
import { burnedCaptionFrame } from '../support/text-frames.js';

const analysis: Analysis = exampleAnalysis();
const plan = examplePlanJson() as unknown as EditPlan;
/** A two-line band ending 40 px under bottomY, as render lays it out; ignores invalid values. */
const band = (bottomY: number): Box => ({ x: 130, y: bottomY - 260, width: 820, height: 300 });
const lowerBand = new Map([['9:16' as const, band(1400)]]);

function world(over: Partial<BurnedCaptionsDeps> = {}) {
  const saved = new Map<string, SavedBurnedCaptions>();
  const warnings: { message: string; fields?: LogFields }[] = [];
  const grayFrames = createFakeGrayFrames(({ index }) => burnedCaptionFrame(index));
  const deps: BurnedCaptionsDeps = {
    work: {
      loadBurnedCaptions: (id) => Promise.resolve(saved.get(id)),
      saveBurnedCaptions: (id, burned) => {
        saved.set(id, burned);
        return Promise.resolve();
      },
    },
    visuals: {
      captionBox: (_style, _canvas, captions) =>
        Promise.resolve(band(captions?.tweaks?.bottomY ?? 1400)),
    },
    grayFrames,
    logger: {
      info: () => undefined,
      warn: (message, fields) => warnings.push({ message, ...(fields ? { fields } : {}) }),
      error: () => undefined,
    },
    ...over,
  };
  return { deps, saved, warnings, grayFrames };
}

describe('burned-in caption check', () => {
  it('warns once found, with the bottomY that puts the band under the apps top bar', async () => {
    const w = world();
    const issues = await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'SOURCE_HAS_CAPTIONS', path: 'captions.enabled' });
    // Band top = bottomY − 260, so bottomY 548 puts it at 288 (15% of 1920).
    expect(issues[0]?.hint).toContain('set_caption_tweaks {tweaks:{bottomY: 548}}');
    expect(w.grayFrames.calls[0]?.atMs).toHaveLength(12);
    expect(w.saved.get(analysis.id)).toMatchObject({ found: true });
  });

  it('reads the saved result instead of sampling again', async () => {
    const w = world();
    await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand });
    await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand });
    expect(w.grayFrames.calls).toHaveLength(1);
  });

  it('does nothing when captions are off', async () => {
    const w = world();
    const off = { ...plan, captions: { ...plan.captions, enabled: false } };
    expect(await burnedCaptionsCheck(w.deps, { plan: off, analysis, boxes: new Map() })).toEqual(
      [],
    );
    expect(w.grayFrames.calls).toHaveLength(0);
  });

  it('stays quiet once the captions sit clear of the burned ones', async () => {
    const w = world();
    const top = new Map([['9:16' as const, band(548)]]);
    expect(await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: top })).toEqual([]);
  });

  it('leaves the move out when render does not take the bottomY', async () => {
    const w = world({ visuals: { captionBox: () => Promise.resolve(band(1400)) } });
    const issues = await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand });
    expect(issues[0]?.code).toBe('SOURCE_HAS_CAPTIONS');
    expect(issues[0]?.hint).not.toContain('bottomY:');
  });

  it('gives no warning and logs it when the frames fail or are too slow', async () => {
    const failing = world({
      grayFrames: { sample: () => Promise.reject(new Error('ffmpeg crashed')) },
    });
    expect(await burnedCaptionsCheck(failing.deps, { plan, analysis, boxes: lowerBand })).toEqual(
      [],
    );
    expect(failing.warnings[0]?.message).toBe('burned-in caption check skipped');
    expect(failing.saved.get(analysis.id)).toEqual({
      status: 'unknown',
      reason: 'THREW: Error: ffmpeg crashed',
    });
    let aborted = false;
    const slow = world({
      burnedCaptionsDeadlineMs: 20,
      grayFrames: {
        sample: (req) =>
          new Promise((resolve) => {
            req.signal?.addEventListener('abort', () => {
              aborted = true;
              resolve(ok([]));
            });
          }),
      },
    });
    expect(await burnedCaptionsCheck(slow.deps, { plan, analysis, boxes: lowerBand })).toEqual([]);
    expect(aborted).toBe(true);
    expect(slow.warnings[0]?.fields).toMatchObject({ code: 'TIMEOUT' });
    expect(slow.saved.get(analysis.id)).toMatchObject({ status: 'unknown' });
  });

  it('does not try again after a saved failure', async () => {
    let calls = 0;
    const w = world({
      grayFrames: {
        sample: () => {
          calls += 1;
          return Promise.reject(new Error('ffmpeg crashed'));
        },
      },
    });
    await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand });
    expect(await burnedCaptionsCheck(w.deps, { plan, analysis, boxes: lowerBand })).toEqual([]);
    expect(calls).toBe(1);
    expect(w.warnings).toHaveLength(1);
  });
});
