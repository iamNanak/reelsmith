import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from './frame-spans.js';
import { holdFrames, lastKeptFrame, videoFramesOnGrid } from './source-length.js';

const grid = { num: 30, den: 1 };
const ntsc = { num: 30000, den: 1001 };

const planEndingAt = (endFrame: number): FrameSpanPlan => ({
  spans: [
    { startFrame: 0, endFrame: 10, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 1 },
    { startFrame: 20, endFrame, outputStartFrame: 10, sourceStartSample: 0, sampleCount: 1 },
  ],
  frameCount: 10 + endFrame - 20,
  sampleCount: 2,
});

describe('lastKeptFrame', () => {
  it('is the end (exclusive) of the latest span, 0 for no spans', () => {
    expect(lastKeptFrame(planEndingAt(90))).toBe(90);
    expect(lastKeptFrame({ spans: [], frameCount: 0, sampleCount: 0 })).toBe(0);
  });
});

describe('videoFramesOnGrid', () => {
  it("prefers the video stream's own duration, on the grid", () => {
    expect(videoFramesOnGrid({ durationMs: 2000, frameCount: 999 }, grid)).toBe(60);
    expect(videoFramesOnGrid({ durationMs: 71_700 }, { num: 24000, den: 1001 })).toBe(1719);
  });

  it('converts a frame or packet count from the stream rate to the grid (an estimate)', () => {
    const sixty = { num: 60, den: 1 };
    expect(videoFramesOnGrid({ frameCount: 120, avgFrameRate: sixty }, grid)).toBe(60);
    expect(videoFramesOnGrid({ packetCount: 1719, avgFrameRate: ntsc }, ntsc)).toBe(1719);
    expect(videoFramesOnGrid({ packetCount: 60, rFrameRate: grid }, grid)).toBe(60);
    expect(videoFramesOnGrid({ packetCount: 60 }, grid)).toBe(60);
  });

  it('is unknown without a duration or a count', () => {
    expect(videoFramesOnGrid({}, grid)).toBeUndefined();
  });
});

describe('holdFrames', () => {
  it('holds the last video frame for the kept frames past the video end, plus a margin', () => {
    // Audio runs 1 s past the video and the cut keeps the tail: 30 frames + 2.
    expect(holdFrames(planEndingAt(90), 60)).toBe(32);
    expect(holdFrames(planEndingAt(61), 60)).toBe(3);
  });

  it('holds nothing when the video covers every kept frame or its length is unknown', () => {
    expect(holdFrames(planEndingAt(60), 60)).toBe(0);
    expect(holdFrames(planEndingAt(50), 60)).toBe(0);
    expect(holdFrames(planEndingAt(90), undefined)).toBe(0);
  });
});
