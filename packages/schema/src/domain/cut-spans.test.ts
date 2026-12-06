import { describe, expect, it } from 'vitest';
import { mergeCutRanges } from './cut-spans.js';

const r = (startMs: number, endMs: number) => ({ startMs, endMs });

describe('mergeCutRanges', () => {
  it('returns nothing for no cuts', () => {
    expect(mergeCutRanges([], 1000)).toEqual([]);
  });

  it('sorts and keeps separate ranges apart', () => {
    expect(mergeCutRanges([r(500, 600), r(100, 200)], 1000)).toEqual([r(100, 200), r(500, 600)]);
  });

  it('merges overlapping and touching ranges', () => {
    expect(mergeCutRanges([r(100, 200), r(200, 300), r(250, 400), r(450, 500)], 1000)).toEqual([
      r(100, 400),
      r(450, 500),
    ]);
  });

  it('keeps a range swallowed by an earlier one', () => {
    expect(mergeCutRanges([r(100, 500), r(200, 300)], 1000)).toEqual([r(100, 500)]);
  });

  it('clamps to the clip and drops ranges past its end', () => {
    expect(mergeCutRanges([r(900, 1200), r(1100, 1300)], 1000)).toEqual([r(900, 1000)]);
  });

  it('does not change its input', () => {
    const input = [r(200, 300), r(100, 250)];
    mergeCutRanges(input, 1000);
    expect(input).toEqual([r(200, 300), r(100, 250)]);
  });
});
