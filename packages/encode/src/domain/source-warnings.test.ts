import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from './frame-spans.js';
import { framesInFile, maskFit, MASK_REPEAT_LIMIT } from './source-warnings.js';

const rate = { num: 30, den: 1 };

const planEndingAt = (endFrame: number): FrameSpanPlan => ({
  spans: [
    { startFrame: 0, endFrame: 10, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 1 },
    { startFrame: 20, endFrame, outputStartFrame: 10, sourceStartSample: 0, sampleCount: 1 },
  ],
  frameCount: 10 + endFrame - 20,
  sampleCount: 2,
});

describe('framesInFile', () => {
  it('trusts the frame count, else derives it from the duration on the grid', () => {
    expect(framesInFile({ frameCount: 59, durationMs: 9000 }, rate)).toBe(59);
    expect(framesInFile({ durationMs: 2000 }, rate)).toBe(60);
    expect(framesInFile({ durationMs: 1001 }, { num: 30000, den: 1001 })).toBe(30);
  });
});

describe('maskFit', () => {
  it('uses a mask that covers every kept frame as it is', () => {
    expect(maskFit({ maskFrames: 60, plan: planEndingAt(60) })).toEqual({ padFrames: 0 });
    expect(maskFit({ maskFrames: 90, plan: planEndingAt(60) })).toEqual({ padFrames: 0 });
  });

  it(`repeats the last mask frame when it is at most ${String(MASK_REPEAT_LIMIT)} short`, () => {
    expect(maskFit({ maskFrames: 58, plan: planEndingAt(60) })).toEqual({ padFrames: 0 });
  });

  it('pads with opaque frames and warns MASK_SHORT when it is more than 2 short', () => {
    const fit = maskFit({ maskFrames: 40, plan: planEndingAt(60) });
    expect(fit.padFrames).toBe(20 + MASK_REPEAT_LIMIT);
    expect(fit.warning?.code).toBe('MASK_SHORT');
    expect(fit.warning?.message).toMatch(/20 frames/);
  });

  it('pads a mask with no frames at all for the whole kept range', () => {
    expect(maskFit({ maskFrames: 0, plan: planEndingAt(60) }).padFrames).toBe(62);
  });
});
