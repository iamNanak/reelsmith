import type { Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { PassContext } from './passes/layer-pass.js';
import { setUpTransitions } from './transition-setup.js';

const rate = { num: 10, den: 1 };
const timeline: Timeline = {
  durationMs: 6000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 3000, outputStartMs: 0 },
    { sourceStartMs: 4000, sourceEndMs: 7000, outputStartMs: 3000 },
  ],
  words: [],
};
const frame = { width: 4, height: 2, data: new Uint8Array(32).fill(100) };
const ctx = (index: number, extra: Partial<PassContext> = {}): PassContext => ({
  index,
  atMs: index * 100,
  view: undefined,
  marks: { drawnUnderSpeaker: false },
  ...extra,
});

describe('setUpTransitions', () => {
  it('is undefined with none, or with no hard cut', () => {
    expect(setUpTransitions({ timeline, rate, mode: 'none' })).toBeUndefined();
    const oneShot = { ...timeline, segments: timeline.segments.slice(0, 1) };
    expect(setUpTransitions({ timeline: oneShot, rate, mode: 'auto' })).toBeUndefined();
  });

  it('passes frames away from the cut through untouched', () => {
    const rig = setUpTransitions({ timeline, rate, mode: 'flash-white' });
    const plain = ctx(10);
    const shown = rig?.apply(frame, plain);
    expect(shown?.frame).toBe(frame);
    expect(shown?.ctx).toBe(plain);
  });

  it('changes the footage at the cut, never during a split', () => {
    const rig = setUpTransitions({ timeline, rate, mode: 'flash-white' });
    expect(rig?.apply(frame, ctx(30)).frame.data[0]).toBeGreaterThan(200);
    const split = ctx(30, { split: { srcY: 0, destY: 0, height: 1 } });
    expect(rig?.apply(frame, split).frame).toBe(frame);
  });

  it('zooms through the camera view and keeps the frame marks shared', () => {
    const rig = setUpTransitions({ timeline, rate, mode: 'zoom-through' });
    const plain = ctx(29);
    const shown = rig?.apply(frame, plain);
    expect(shown?.ctx.view?.width).toBeLessThan(4);
    expect(shown?.ctx.marks).toBe(plain.marks);
  });
});
