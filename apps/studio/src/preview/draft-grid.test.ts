import { describe, expect, it } from 'vitest';
import { draftKey, windowOf, windowRange, wantedWindows } from './draft-grid.js';

describe('draft grid', () => {
  it('puts a time in its 6 s window', () => {
    expect([windowOf(0), windowOf(5999), windowOf(6000)]).toEqual([0, 0, 1]);
  });

  it('cuts the last window short and has none past the end', () => {
    expect(windowRange(10, 66_000)).toEqual({ startMs: 60_000, endMs: 66_000 });
    expect(windowRange(11, 66_000)).toBeUndefined();
    expect(windowRange(0, 4_000)).toEqual({ startMs: 0, endMs: 4_000 });
    expect(windowRange(-1, 4_000)).toBeUndefined();
  });

  it('folds a tail shorter than two frames into the window before (36.03 s at 29.97 fps)', () => {
    const frameMs = 1001 / 30;
    const reel = { durationMs: 36_030, frameMs };
    expect(windowRange(5, 36_030, frameMs)).toEqual({ startMs: 30_000, endMs: 36_030 });
    expect(windowRange(6, 36_030, frameMs)).toBeUndefined();
    expect(windowOf(36_029, reel)).toBe(5);
    expect(wantedWindows({ playheadMs: 35_000, ...reel, playing: true, rate: 1 })).toEqual([5]);
  });

  it('keeps a tail of two frames or more as its own window (30.1 s and 6.95 s)', () => {
    const frameMs = 1001 / 30;
    expect(windowRange(5, 30_100, frameMs)).toEqual({ startMs: 30_000, endMs: 30_100 });
    expect(windowRange(1, 6_950, 1000 / 30)).toEqual({ startMs: 6_000, endMs: 6_950 });
    expect(windowOf(6_949, { durationMs: 6_950, frameMs: 1000 / 30 })).toBe(1);
  });

  it('wants the playhead window and one ahead when paused', () => {
    const paused = { playheadMs: 13_000, durationMs: 66_000, playing: false, rate: 1 };
    expect(wantedWindows(paused)).toEqual([2, 3]);
  });

  it('looks further ahead the faster it plays', () => {
    const fast = { playheadMs: 13_000, durationMs: 66_000, playing: true, rate: 2 };
    expect(wantedWindows(fast)).toEqual([2, 3, 4, 5, 6]);
  });

  it('stops at the end of the reel', () => {
    const end = { playheadMs: 62_000, durationMs: 66_000, playing: true, rate: 1 };
    expect(wantedWindows(end)).toEqual([10]);
  });

  it('gives one key whatever the option order, and another for a different window', () => {
    const base = { planId: 'p', canvas: '9:16', window: 3, stride: 'auto', scale: 0.5 };
    const a = draftKey({ ...base, options: { b: 1, a: 2 } });
    expect(a).toBe(draftKey({ ...base, options: { a: 2, b: 1 } }));
    expect(a).not.toBe(draftKey({ ...base, options: { a: 2, b: 1 }, window: 4 }));
  });

  it('sorts nested option keys too', () => {
    const base = { planId: 'p', canvas: '9:16', window: 0, stride: 1, scale: 1 };
    expect(draftKey({ ...base, options: { o: { y: 1, x: 2 } } })).toBe(
      draftKey({ ...base, options: { o: { x: 2, y: 1 } } }),
    );
  });
});
