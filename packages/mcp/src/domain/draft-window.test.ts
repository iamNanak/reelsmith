import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { draftFrames, framesProblem, strideFor } from './draft-window.js';

function unwrap<T>(result: Result<T, EngineError>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}

const rate = { num: 30, den: 1 };

describe('draftFrames', () => {
  it('takes every second frame from the first one at or after the start', () => {
    expect(
      draftFrames({ frameCount: 1980, rate, startMs: 12_000, endMs: 18_000, stride: 'auto' }),
    ).toEqual(
      ok({
        indices: Array.from({ length: 90 }, (_, k) => 360 + 2 * k),
        fps: { num: 15, den: 1 },
        startMs: 12_000,
        endMs: 18_000,
      }),
    );
  });

  it('stops at the end of the reel and says where', () => {
    const tail = { frameCount: 1980, rate, startMs: 63_000, endMs: 69_000, stride: 2 } as const;
    expect(unwrap(draftFrames(tail)).indices.length).toBe(45);
    expect(unwrap(draftFrames(tail)).endMs).toBe(66_000);
  });

  it('starts on the frame grid of a fractional rate', () => {
    const ntsc = { num: 30000, den: 1001 };
    const window = unwrap(
      draftFrames({ frameCount: 1980, rate: ntsc, startMs: 12_000, endMs: 13_000, stride: 2 }),
    );
    expect(window.indices[0]).toBe(360);
    expect(window.fps).toEqual({ num: 15000, den: 1001 });
    // The window's first frame is the time its file's timestamp 0 stands for.
    expect(window.startMs).toBeCloseTo(12_012, 6);
  });

  it('rounds the first frame up to the stride so every window shares one grid', () => {
    const window = unwrap(
      draftFrames({ frameCount: 1980, rate, startMs: 12_040, endMs: 13_000, stride: 2 }),
    );
    expect(window.indices[0]).toBe(362);
    expect(window.startMs).toBeCloseTo(12_066.667, 3);
  });

  it('keeps the source rate with stride 1', () => {
    expect(
      unwrap(draftFrames({ frameCount: 1980, rate, startMs: 1_000, endMs: 2_000, stride: 1 })).fps,
    ).toEqual(rate);
  });

  it('refuses a window outside the reel, too long, empty, negative or not a number', () => {
    for (const bad of [
      { startMs: 66_000, endMs: 67_000 },
      { startMs: 0, endMs: 10_001 },
      { startMs: 5_000, endMs: 5_000 },
      { startMs: -1_000, endMs: 1_000 },
      { startMs: Number.NaN, endMs: 1_000 },
      { startMs: 0, endMs: Number.POSITIVE_INFINITY },
      { startMs: Number.NEGATIVE_INFINITY, endMs: 1_000 },
    ]) {
      expect(draftFrames({ frameCount: 1980, rate, stride: 1, ...bad })).toMatchObject({
        ok: false,
        error: { code: 'DRAFT_OUT_OF_RANGE' },
      });
    }
  });
});

describe('strideFor', () => {
  it('draws every frame below 25 fps and every second from 25 fps up', () => {
    expect(strideFor('auto', { num: 24, den: 1 })).toBe(1);
    expect(strideFor('auto', { num: 25, den: 1 })).toBe(2);
    expect(strideFor('auto', { num: 30000, den: 1001 })).toBe(2);
    expect(strideFor(1, { num: 60, den: 1 })).toBe(1);
    expect(strideFor(2, { num: 24, den: 1 })).toBe(2);
  });
});

describe('framesProblem', () => {
  it('accepts ascending unique whole frames inside the reel', () => {
    expect(framesProblem([0, 2, 4], 5)).toBeUndefined();
  });

  it('names what is wrong with a frame list', () => {
    expect(framesProblem([], 10)).toMatch(/no frames/);
    expect(framesProblem([1, 1.5], 10)).toMatch(/whole/);
    expect(framesProblem([3, 2], 10)).toMatch(/ascending/);
    expect(framesProblem([2, 2], 10)).toMatch(/ascending/);
    expect(framesProblem([8, 10], 10)).toMatch(/inside/);
    expect(framesProblem([-1, 2], 10)).toMatch(/inside/);
  });
});
