import { describe, expect, it } from 'vitest';
import type { FrameSpanPlan } from './frame-spans.js';
import {
  deliverExpr,
  lutFades,
  PRE_ROLL_SEC,
  windowGridFilters,
  windowPlan,
} from './frame-window.js';

const rate = { num: 30, den: 1 };
const span = (startFrame: number, endFrame: number, outputStartFrame: number) => ({
  startFrame,
  endFrame,
  outputStartFrame,
  sourceStartSample: 0,
  sampleCount: 0,
});
const plan: FrameSpanPlan = {
  spans: [span(0, 300, 0), span(400, 700, 300)],
  frameCount: 600,
  sampleCount: 0,
};
const only = Array.from({ length: 20 }, (_, k) => 280 + 2 * k); // 280…318, across the cut

describe('windowPlan', () => {
  it('clips the spans to the window and re-bases them on its first frame', () => {
    const win = windowPlan(plan, { only, rate, offset: 0 });
    expect(win.firstFrame).toBe(280);
    expect(win.lastFrame).toBe(318);
    expect(win.spans.map((s) => [s.startFrame, s.endFrame, s.outputStartFrame])).toEqual([
      [280, 300, 0],
      [400, 419, 20],
    ]);
    expect(win.deliver).toEqual(only.map((i) => i - 280));
    expect(win.seekSec).toBeCloseTo(280 / 30 - 0.5, 9);
  });

  it('decodes half a second before the window', () => {
    expect(PRE_ROLL_SEC).toBe(0.5);
  });

  it('never seeks before the start of the file', () => {
    expect(windowPlan(plan, { only: [0, 1, 2], rate, offset: 0 }).seekSec).toBe(0);
  });

  it('seeks from the source frame plus the offset', () => {
    const win = windowPlan(plan, { only: [310], rate: { num: 30000, den: 1001 }, offset: 3 });
    expect(win.spans.map((s) => s.startFrame)).toEqual([410]);
    expect(win.seekSec).toBeCloseTo((413 * 1001) / 30000 - 0.5, 9);
  });

  it('in-progress fade pulls firstFrame back to the fade start', () => {
    const fades = [{ from: 100, to: 110 }];
    expect(windowPlan(plan, { only: [105, 107], rate, offset: 0, fades }).firstFrame).toBe(100);
    expect(windowPlan(plan, { only: [105, 107], rate, offset: 0, fades }).deliver).toEqual([5, 7]);
    expect(windowPlan(plan, { only: [120], rate, offset: 0, fades }).firstFrame).toBe(120);
    expect(windowPlan(plan, { only: [100], rate, offset: 0, fades }).firstFrame).toBe(100);
  });

  it('rejects an empty frame list', () => {
    expect(() => windowPlan(plan, { only: [], rate, offset: 0 })).toThrow(/frame/);
  });
});

describe('windowGridFilters', () => {
  it('offset 3 adds 3 to every select bound', () => {
    const filters = windowGridFilters(windowPlan(plan, { only, rate, offset: 3 }), {
      rate,
      offset: 3,
    });
    expect(filters.map((f) => f.name)).toEqual(['fps', 'select', 'setpts']);
    expect(filters[1]?.args).toEqual(['between(pts,283,302)+between(pts,403,421)']);
  });

  it('holds the tail like the full grid when holdFrames is set', () => {
    const filters = windowGridFilters(windowPlan(plan, { only, rate, offset: 0 }), {
      rate,
      offset: 0,
      holdFrames: 4,
    });
    expect(filters).toEqual([
      { name: 'fps', args: { fps: '30/1' } },
      { name: 'tpad', args: { stop_mode: 'clone', stop: 4 } },
      { name: 'select', args: ['between(pts,280,299)+between(pts,400,418)'] },
      { name: 'setpts', args: ['N*1/30/TB'] },
    ]);
  });
});

describe('lutFades', () => {
  it('lists the fade-in and fade-out frames of each range', () => {
    const range = { lutPath: '/l.cube', strength: 1 };
    expect(
      lutFades([
        { ...range, fadeInFrom: 100, fullFrom: 110, fullTo: 200, endBefore: 215 },
        { ...range, fadeInFrom: 300, fullFrom: 300, fullTo: 400, endBefore: 400 },
      ]),
    ).toEqual([
      { from: 100, to: 110 },
      { from: 200, to: 215 },
    ]);
  });
});

describe('deliverExpr', () => {
  it('groups the frames into runs of one step', () => {
    expect(deliverExpr([0, 2, 4, 6])).toBe('between(n,0,6)*not(mod(n-0,2))');
    expect(deliverExpr([0, 1, 2])).toBe('between(n,0,2)');
    expect(deliverExpr([3, 10, 12, 14])).toBe('eq(n,3)+between(n,10,14)*not(mod(n-10,2))');
    expect(deliverExpr([5])).toBe('eq(n,5)');
  });
});
