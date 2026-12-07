import { describe, expect, it } from 'vitest';
import { centreAt, facePath, type FaceSample } from './face-centres.js';

const box = (cx: number, cy = 0.3) => ({ x: cx - 0.1, y: cy - 0.1, w: 0.2, h: 0.2 });

/** Samples every 100 ms from `fromMs`, face centre at x = cx(i). */
function track(count: number, cx: (i: number) => number, fromMs = 0): FaceSample[] {
  return Array.from({ length: count }, (_, i) => ({ atMs: fromMs + i * 100, box: box(cx(i)) }));
}

describe('facePath', () => {
  it('is empty when no face was ever seen', () => {
    expect(facePath([{ atMs: 0 }, { atMs: 100 }]).centres).toEqual([]);
  });

  it('fills gaps with the last seen centre (the first one before any)', () => {
    const samples: FaceSample[] = [{ atMs: 0 }, { atMs: 100, box: box(0.4) }, { atMs: 200 }];
    const xs = facePath(samples, 0).centres.map((c) => c.x);
    expect(xs.map((x) => x.toFixed(3))).toEqual(['0.400', '0.400', '0.400']);
  });

  it('averages detector jitter over ±250 ms', () => {
    const jitter = track(20, (i) => (i % 2 === 0 ? 0.48 : 0.52));
    const middle = facePath(jitter).centres.slice(5, 15);
    expect(middle.every((c) => Math.abs(c.x - 0.5) < 0.005)).toBe(true);
  });

  it('splits at a jump that stays (a shot change) and never smooths across it', () => {
    const shots = [...track(10, () => 0.3), ...track(10, () => 0.7, 1000)];
    const path = facePath(shots);
    expect(path.shotStartsMs).toEqual([1000]);
    expect(path.centres[9]?.x).toBeCloseTo(0.3, 6);
    expect(path.centres[10]?.x).toBeCloseTo(0.7, 6);
    expect(centreAt(path, 950).x).toBeCloseTo(0.3, 6);
  });

  it('a one-sample detector flip is not a shot change', () => {
    const flip = track(20, (i) => (i === 10 ? 0.8 : 0.3));
    expect(facePath(flip).shotStartsMs).toEqual([]);
  });
});

describe('centreAt', () => {
  const path = facePath(
    track(3, (i) => 0.2 + 0.1 * i),
    0,
  );

  it('interpolates between samples and holds past both ends', () => {
    expect(centreAt(path, 50).x).toBeCloseTo(0.25, 6);
    expect(centreAt(path, -500).x).toBeCloseTo(0.2, 6);
    expect(centreAt(path, 5000).x).toBeCloseTo(0.4, 6);
  });
});
