import { describe, expect, it } from 'vitest';
import { createParityAccumulator, maskIou, meanAbsDiff, summarize } from './mask-parity.js';

const mask = (...values: number[]) => new Uint8Array(values);

describe('maskIou', () => {
  it('counts pixels at 128 or above as person', () => {
    expect(maskIou(mask(255, 255, 0, 0), mask(255, 0, 0, 0))).toBe(0.5);
    expect(maskIou(mask(128, 127), mask(200, 0))).toBe(1);
  });

  it('is 1 when both masks are empty', () => {
    expect(maskIou(mask(0, 10), mask(0, 0))).toBe(1);
  });
});

describe('meanAbsDiff', () => {
  it('averages the absolute pixel change', () => {
    expect(meanAbsDiff(mask(0, 10), mask(4, 0))).toBe(7);
    expect(meanAbsDiff(mask(), mask())).toBe(0);
  });
});

describe('summarize', () => {
  it('gives mean, 5th percentile and minimum', () => {
    const values = Array.from({ length: 21 }, (_, i) => i / 20);
    const summary = summarize(values);
    expect(summary.count).toBe(21);
    expect(summary.mean).toBeCloseTo(0.5, 6);
    expect(summary.p5).toBeCloseTo(0.05, 6);
    expect(summary.min).toBe(0);
  });

  it('is NaN with no values', () => {
    expect(Number.isNaN(summarize([]).mean)).toBe(true);
  });
});

describe('createParityAccumulator', () => {
  it('measures agreement per frame and flicker on still pairs only', () => {
    const parity = createParityAccumulator();
    const still = mask(50, 50);
    parity.add({ reference: mask(255, 0), candidate: mask(255, 0), source: still });
    parity.add({ reference: mask(255, 0), candidate: mask(0, 255), source: still });
    parity.add({ reference: mask(0, 255), candidate: mask(0, 255), source: mask(200, 200) });
    const report = parity.report();
    expect(report.agreement.count).toBe(3);
    expect(report.agreement.mean).toBeCloseTo(2 / 3, 6);
    expect(report.referenceStill).toMatchObject({ count: 1, mean: 1 });
    expect(report.candidateStill).toMatchObject({ count: 1, mean: 0 });
    expect(report.referenceFlicker).toBeCloseTo((0 + 255) / 2, 6);
    expect(report.candidateFlicker).toBeCloseTo((255 + 0) / 2, 6);
  });
});
