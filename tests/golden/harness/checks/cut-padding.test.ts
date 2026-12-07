import { describe, expect, it } from 'vitest';
import { checkCutPadding, measureCutPadding } from './cut-padding.js';

const word = (startMs: number, endMs: number, filler = false) => ({
  range: { startMs, endMs },
  filler,
});
const cut = (id: string, startMs: number, endMs: number) => ({
  id,
  range: { startMs, endMs },
});
const words = [word(500, 900), word(1000, 1400), word(1500, 1700, true), word(2000, 2400)];

describe('measureCutPadding', () => {
  it('measures the air between each inner cut edge and the nearest kept word', () => {
    const pads = measureCutPadding({ cuts: [cut('c1', 1550, 1850)], words, durationMs: 3000 });

    expect(pads).toEqual([
      { cut: 'c1', edge: 'start', padMs: 150 },
      { cut: 'c1', edge: 'end', padMs: 150 },
    ]);
  });

  it('skips edges at the clip start and end, and words removed by other cuts', () => {
    const cuts = [cut('lead', 0, 350), cut('tail', 2600, 3000)];

    expect(measureCutPadding({ cuts, words, durationMs: 3000 })).toEqual([
      { cut: 'lead', edge: 'end', padMs: 150 },
      { cut: 'tail', edge: 'start', padMs: 200 },
    ]);
  });

  it('ignores the recipe trim, which is not an edit cut', () => {
    const cuts = [cut('trim-end', 1100, 3000)];

    expect(measureCutPadding({ cuts, words, durationMs: 3000 })).toEqual([]);
  });
});

describe('checkCutPadding', () => {
  it('passes when every edge keeps 120–200 ms of air', () => {
    const result = checkCutPadding([
      { cut: 'c1', edge: 'start', padMs: 120 },
      { cut: 'c1', edge: 'end', padMs: 200 },
    ]);

    expect(result).toMatchObject({ status: 'pass', metrics: { edges: 2, minPadMs: 120 } });
  });

  it('fails naming edges that are too tight or too loose', () => {
    const result = checkCutPadding([
      { cut: 'c1', edge: 'start', padMs: 90 },
      { cut: 'c2', edge: 'end', padMs: 450 },
    ]);

    expect(result.status).toBe('fail');
    expect(result.detail).toBe('2 cut edges outside 120–200 ms: c1 start 90 ms, c2 end 450 ms');
  });

  it('is skipped when the plan has no cut edges next to speech', () => {
    expect(checkCutPadding([]).status).toBe('skip');
  });
});
