import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { checkCutsAgainstWords } from './analysis-check-cuts.js';
import { mergeCutRanges } from './cut-spans.js';

const { words } = parsedAnalysis().transcript;

function check(...ranges: [number, number][]) {
  const { cuts } = parsedPlan({
    cuts: ranges.map(([startMs, endMs], i) => ({
      id: `c-${String(i)}`,
      range: { startMs, endMs },
      reason: 'manual' as const,
    })),
  });
  const spans = mergeCutRanges(
    cuts.map((cut) => cut.range),
    8000,
  );
  return checkCutsAgainstWords({ cuts, spans, words });
}

describe('checkCutsAgainstWords: CUT_SPLITS_WORD', () => {
  it('accepts the fixture cuts, which remove whole words with padding', () => {
    expect(check([1250, 1550], [2950, 4850])).toEqual([]);
  });

  it('flags a cut that starts inside a word', () => {
    expect(check([1400, 1550])).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'CUT_SPLITS_WORD',
        path: 'cuts[0].range',
        message: expect.stringContaining('"um" (1300–1500 ms)') as unknown,
        hint: expect.stringContaining('before 1300 ms or after 1500 ms') as unknown,
      }),
    ]);
  });

  it('flags a cut that ends inside a word', () => {
    const issues = check([1250, 1400]);
    expect(issues.map((issue) => issue.code)).toEqual(['CUT_SPLITS_WORD']);
  });

  it('flags a cut that sits inside a single word', () => {
    expect(check([1350, 1450]).map((issue) => issue.code)).toEqual(['CUT_SPLITS_WORD']);
  });

  it('accepts a cut whose edges touch the word exactly', () => {
    expect(check([1300, 1500])).toEqual([]);
  });
});

describe('checkCutsAgainstWords: CUT_TOO_TIGHT', () => {
  it('warns when the cut starts within 120 ms after a kept word', () => {
    expect(check([1200, 1550])).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'CUT_TOO_TIGHT',
        path: 'cuts[0].range.startMs',
        hint: expect.stringContaining('120–200 ms') as unknown,
      }),
    ]);
  });

  it('warns when the cut ends within 120 ms before a kept word', () => {
    const issues = check([1250, 1600]);
    expect(issues).toEqual([
      expect.objectContaining({ code: 'CUT_TOO_TIGHT', path: 'cuts[0].range.endMs' }),
    ]);
  });

  it('accepts a gap of exactly 120 ms', () => {
    expect(check([1220, 1580])).toEqual([]);
  });

  it('only looks at the nearest kept word on each side', () => {
    // "today" ends at 1100 (gap 150); "So" ends at 700 is further away and irrelevant.
    expect(check([1250, 1550])).toEqual([]);
  });

  it('ignores words removed by another cut', () => {
    // "um" (1300–1500) is removed by the first cut, so the second cut's nearest kept word
    // before it is "today" (ends 1100), 450 ms away.
    expect(check([1250, 1550], [1550, 1580])).toEqual([]);
  });

  it('handles a cut starting at 0 with no word before it', () => {
    expect(check([0, 350])).toEqual([]);
  });

  it('warns on both cuts tight around the same kept word', () => {
    // "I" is 1700–1800: cut 0 ends 50 ms before it, cut 1 starts 30 ms after it.
    // Cut 1 also removes "want" and ends 30 ms before "to".
    const issues = check([1250, 1650], [1830, 2120]);
    expect(issues.map((issue) => issue.path)).toEqual([
      'cuts[0].range.endMs',
      'cuts[1].range.startMs',
      'cuts[1].range.endMs',
    ]);
  });
});

describe('checkCutsAgainstWords: merged cuts', () => {
  it('accepts touching cuts that together remove one word', () => {
    // "um" (1300–1500) is split between the two cuts, but together they remove all of it.
    expect(check([1250, 1400], [1400, 1550])).toEqual([]);
  });

  it('accepts overlapping cuts that together remove one word', () => {
    expect(check([1250, 1450], [1350, 1550])).toEqual([]);
  });

  it('flags every cut touching a word that merged cuts still split', () => {
    const issues = check([1250, 1400], [1400, 1450]);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['CUT_SPLITS_WORD', 'cuts[0].range'],
      ['CUT_SPLITS_WORD', 'cuts[1].range'],
    ]);
  });

  it('skips an edge that another touching cut continues past', () => {
    // Merged span is 1250–1620; only its outer end (80 ms before "I") is tight.
    expect(check([1250, 1550], [1550, 1620]).map((issue) => issue.path)).toEqual([
      'cuts[1].range.endMs',
    ]);
  });
});
