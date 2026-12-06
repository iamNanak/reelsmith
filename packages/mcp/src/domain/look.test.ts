import type { RenderReport } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  fitImageBudget,
  lookLabel,
  MAX_IMAGE_BYTES,
  pickLookTimes,
  visibleWordAt,
} from './look.js';

describe('pickLookTimes', () => {
  it('spreads 6 moments when none are asked for', () => {
    expect(pickLookTimes(7000)).toEqual([1000, 2000, 3000, 4000, 5000, 6000]);
  });

  it('keeps at most 8 requested moments, clamped into the video', () => {
    const times = pickLookTimes(5000, [-5, 100, 9999, 1, 2, 3, 4, 5, 6]);
    expect(times).toEqual([0, 100, 4999, 1, 2, 3, 4, 5]);
  });
});

describe('labels', () => {
  const report = {
    captionEvents: [{ word: 3, text: 'store', startMs: 1000, endMs: 1300 }],
  } as unknown as RenderReport;

  it('names the visible caption word', () => {
    expect(visibleWordAt(report, 1100)).toBe('store');
    expect(visibleWordAt(report, 1300)).toBeUndefined();
    expect(lookLabel(1100, 'store')).toBe('1.1s "store"');
    expect(lookLabel(0, undefined)).toBe('0.0s');
  });
});

describe('fitImageBudget', () => {
  it('drops images over 400 KB and stops at 2.5 MB in total', () => {
    const big = MAX_IMAGE_BYTES;
    const decision = fitImageBudget([big + 1, big, big, big, big, big, big, big], ['a', 'b']);
    expect(decision.keep).toEqual([1, 2, 3, 4, 5, 6]);
    expect(decision.notes).toHaveLength(2);
    expect(decision.notes[0]).toContain('frame a skipped');
  });
});
