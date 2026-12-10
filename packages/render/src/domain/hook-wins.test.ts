import { describe, expect, it } from 'vitest';
import { scheduleCues, type CueRequest } from './cue-schedule.js';
import {
  delayCuesAfterHook,
  hookEndMs,
  hookOverlapsCue,
  hookOverlapsVisual,
  overlapsHook,
  windowAfterHook,
} from './hook-wins.js';
import type { CueMarkers } from './lottie-markers.js';

const MARKERS: CueMarkers = {
  fps: 30,
  in: { startFrame: 0, durationFrames: 12 }, // 400 ms
  hold: { startFrame: 12, durationFrames: 0 },
  out: { startFrame: 60, durationFrames: 15 }, // 500 ms
};

function request(id: string, startMs: number, endMs: number): CueRequest {
  return { id, slot: 'featured', anchor: { startMs, endMs } };
}

describe('hookEndMs', () => {
  it('is the end of the hook card exit, in whole ms, cut by the reel', () => {
    const hook = { ...request('hook', 0, 3000), slot: 'hook', opening: true };
    expect(hookEndMs(scheduleCues([hook], { markers: MARKERS, durationMs: 9000 }))).toBe(3500);
    expect(hookEndMs(scheduleCues([hook], { markers: MARKERS, durationMs: 2000 }))).toBe(2000);
    expect(hookEndMs([])).toBeUndefined();
  });
});

describe('delayCuesAfterHook', () => {
  it('returns cues clear of the hook unchanged (the same objects)', () => {
    const clear = [request('a', 4000, 4500), request('b', 6000, 6300)];
    const result = delayCuesAfterHook(clear, { markers: MARKERS, endMs: 3500 });
    expect(result.requests).toEqual(clear);
    expect(result.requests[0]).toBe(clear[0]);
    expect(result).toMatchObject({ moved: [], dropped: [] });
  });

  it("starts an overlapping cue's entrance when the hook ends, keeping its anchor end", () => {
    // The entrance would start at 3500 - 400 = 3100, inside the hook.
    const options = { markers: MARKERS, endMs: 3500 };
    const result = delayCuesAfterHook([request('a', 3500, 5000)], options);
    expect(result.requests[0]?.anchor).toEqual({ startMs: 3900, endMs: 5000 });
    expect(result.moved).toEqual(['a']);
    const [cue] = scheduleCues(result.requests, { markers: MARKERS, durationMs: 9000 });
    expect(cue?.visibleFromMs).toBe(3500);
  });

  it('drops a cue with no hold left after the hook', () => {
    const requests = [request('a', 1000, 1300), request('b', 3600, 3900)];
    const result = delayCuesAfterHook(requests, { markers: MARKERS, endMs: 3500 });
    expect(result).toEqual({ requests: [], moved: [], dropped: ['a', 'b'] });
  });

  it('never moves the opening cue itself', () => {
    const hook = { ...request('hook', 0, 3000), opening: true };
    const result = delayCuesAfterHook([hook], { markers: MARKERS, endMs: 3500 });
    expect(result.requests).toEqual([hook]);
  });
});

describe('windowAfterHook and overlapsHook', () => {
  it('keeps, moves or drops a window', () => {
    const late = { startMs: 4000, endMs: 5000 };
    expect(windowAfterHook(late, 3500)).toBe(late);
    expect(windowAfterHook({ startMs: 1000, endMs: 5000 }, 3500)).toEqual({
      startMs: 3500,
      endMs: 5000,
    });
    expect(windowAfterHook({ startMs: 1000, endMs: 3500 }, 3500)).toBeUndefined();
  });

  it('overlaps only while the hook is on', () => {
    expect(overlapsHook({ startMs: 3499, endMs: 4000 }, 3500)).toBe(true);
    expect(overlapsHook({ startMs: 3500, endMs: 4000 }, 3500)).toBe(false);
  });
});

describe('hook overlap warnings', () => {
  it('names moved and dropped cues at the slot path', () => {
    expect(hookOverlapsCue('featured', { endMs: 3500, moved: [], dropped: [] })).toBeUndefined();
    const issue = hookOverlapsCue('featured', { endMs: 3500, moved: ['a'], dropped: ['b'] });
    expect(issue).toMatchObject({
      severity: 'warning',
      code: 'HOOK_OVERLAPS_CUE',
      path: 'style.slots.featured',
    });
    expect(issue?.message).toContain('cue a starts after it; cue b is not shown');
    const many = hookOverlapsCue('featured', { endMs: 3500, moved: [], dropped: ['b', 'c'] });
    expect(many?.message).toContain('cues b, c are not shown (their words end first)');
  });

  it('tells a split screen from another visual', () => {
    const overlap = { endMs: 3500, window: { startMs: 1000, endMs: 5000 } };
    const split = hookOverlapsVisual({ id: 's', split: true, path: 'visuals[0]' }, overlap);
    const plate = hookOverlapsVisual({ id: 'p', split: false, path: 'visuals[1]' }, overlap);
    expect([split.code, split.path, plate.code, plate.path]).toEqual([
      'HOOK_OVERLAPS_SPLIT',
      'visuals[0]',
      'HOOK_OVERLAPS_VISUAL',
      'visuals[1]',
    ]);
    expect(split.message).toContain('starts after the hook ends');
    expect(plate.message).toContain('drawn above it');
  });
});
