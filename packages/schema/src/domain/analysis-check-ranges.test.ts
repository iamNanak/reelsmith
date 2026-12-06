import { describe, expect, it } from 'vitest';
import { parsedPlan } from '../../test/fixtures.js';
import { checkCutRanges } from './analysis-check-ranges.js';

function cuts(...ranges: [number, number][]) {
  return parsedPlan({
    cuts: ranges.map(([startMs, endMs], i) => ({
      id: `c-${String(i)}`,
      range: { startMs, endMs },
      reason: 'manual' as const,
    })),
  }).cuts;
}

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe('checkCutRanges', () => {
  it('accepts cuts inside the clip', () => {
    expect(checkCutRanges({ cuts: cuts([1250, 1550]), durationMs: 8000 })).toEqual([]);
  });

  it('accepts a cut ending exactly at the clip end', () => {
    expect(checkCutRanges({ cuts: cuts([6500, 8000]), durationMs: 8000 })).toEqual([]);
  });

  it('flags a cut ending after the clip end', () => {
    const issues = checkCutRanges({ cuts: cuts([0, 500], [6500, 8001]), durationMs: 8000 });

    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'OUT_OF_RANGE',
        path: 'cuts[1].range.endMs',
      }),
    ]);
  });

  it('flags output under one second after merging and clamping', () => {
    const issues = checkCutRanges({
      cuts: cuts([0, 4000], [3500, 5000], [5000, 7500], [7200, 9000]),
      durationMs: 8000,
    });

    expect(codes(issues)).toEqual(['OUT_OF_RANGE', 'EMPTY_OUTPUT']);
    expect(issues[1]).toMatchObject({ severity: 'error', path: 'cuts' });
  });

  it('accepts exactly one second of kept footage', () => {
    expect(checkCutRanges({ cuts: cuts([0, 3000], [4000, 8000]), durationMs: 8000 })).toEqual([]);
  });

  it('flags 999 ms of kept footage', () => {
    const issues = checkCutRanges({ cuts: cuts([0, 3000], [3999, 8000]), durationMs: 8000 });
    expect(codes(issues)).toEqual(['EMPTY_OUTPUT']);
  });

  it('flags a clip shorter than one second with no cuts', () => {
    expect(codes(checkCutRanges({ cuts: [], durationMs: 900 }))).toEqual(['EMPTY_OUTPUT']);
  });
});
