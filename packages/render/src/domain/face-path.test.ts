import { describe, expect, it } from 'vitest';
import { faceAt, smoothFacePath, type FaceSample } from './face-path.js';

const box = (x: number, y: number) => ({ x, y, w: 0.2, h: 0.2 });

describe('smoothFacePath', () => {
  it('is empty when no face was ever seen', () => {
    expect(smoothFacePath([{ atMs: 0 }, { atMs: 100 }])).toEqual([]);
  });

  it('uses box centres and holds the last seen face over gaps', () => {
    const samples: FaceSample[] = [{ atMs: 0 }, { atMs: 1000, box: box(0.4, 0.2) }, { atMs: 2000 }];
    const path = smoothFacePath(samples, 0);
    expect(path.map((p) => [p.atMs, p.x, p.y])).toEqual([
      [0, 0.5, 0.30000000000000004],
      [1000, 0.5, 0.30000000000000004],
      [2000, 0.5, 0.30000000000000004],
    ]);
  });

  it('removes frame-to-frame jitter', () => {
    const samples = Array.from({ length: 30 }, (_, i) => ({
      atMs: i * 100,
      box: box(i % 2 === 0 ? 0.3 : 0.34, 0.2),
    }));
    const xs = smoothFacePath(samples).map((p) => p.x);
    const inner = xs.slice(5, -5);
    expect(Math.max(...inner) - Math.min(...inner)).toBeLessThan(0.01);
  });

  it('is the same for samples in any order', () => {
    const samples = [
      { atMs: 200, box: box(0.1, 0.1) },
      { atMs: 0, box: box(0.5, 0.5) },
    ];
    expect(smoothFacePath(samples)).toEqual(smoothFacePath([...samples].reverse()));
  });
});

describe('faceAt', () => {
  const path = [
    { atMs: 0, x: 0.2, y: 0.4 },
    { atMs: 1000, x: 0.6, y: 0.4 },
  ];

  it('interpolates between samples and holds past the ends', () => {
    expect(faceAt(path, 500)).toEqual({ x: 0.4, y: 0.4 });
    expect(faceAt(path, -50)).toEqual({ x: 0.2, y: 0.4 });
    expect(faceAt(path, 5000)).toEqual({ x: 0.6, y: 0.4 });
  });

  it('falls back to the centre on an empty path', () => {
    expect(faceAt([], 10)).toEqual({ x: 0.5, y: 0.5 });
  });
});
