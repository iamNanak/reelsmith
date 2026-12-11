import { describe, expect, it } from 'vitest';
import { cropAt, cropExpr, shiftCropPath, type CropPath } from './crop-path.js';

const scaled = { width: 3414, height: 1920 };

const still: CropPath = { scaled, start: { x: 920, y: 0 }, moves: [] };

const moving: CropPath = {
  scaled,
  start: { x: 920, y: 0 },
  moves: [
    { startFrame: 100, frames: 15, dx: 248, dy: 0 },
    { startFrame: 300, frames: 0, dx: -1030, dy: 0 },
  ],
};

describe('cropAt', () => {
  it('rests at the start without moves', () => {
    expect(cropAt(still, 0)).toEqual({ x: 920, y: 0 });
    expect(cropAt(still, 9999)).toEqual({ x: 920, y: 0 });
  });

  it('eases with smoothstep: still before, half way at the middle, there at the end', () => {
    expect(cropAt(moving, 99)).toEqual({ x: 920, y: 0 });
    expect(cropAt(moving, 100)).toEqual({ x: 920, y: 0 });
    expect(cropAt(moving, 107).x).toBeGreaterThan(920 + 124 - 20);
    expect(cropAt(moving, 107).x).toBeLessThan(920 + 124 + 20);
    expect(cropAt(moving, 115)).toEqual({ x: 1168, y: 0 });
    expect(cropAt(moving, 299)).toEqual({ x: 1168, y: 0 });
  });

  it('jumps on the frame of a cut', () => {
    expect(cropAt(moving, 300)).toEqual({ x: 138, y: 0 });
  });

  it('is always even and never steps backwards during an ease', () => {
    const xs = Array.from({ length: 20 }, (_, k) => cropAt(moving, 98 + k).x);
    expect(xs.every((x) => x % 2 === 0)).toBe(true);
    expect(xs.every((x, k) => k === 0 || x >= (xs[k - 1] ?? 0))).toBe(true);
  });
});

describe('cropExpr', () => {
  it('is a plain number for an axis that never moves', () => {
    expect(cropExpr(still, 'x')).toBe('920');
    expect(cropExpr(moving, 'y')).toBe('0');
  });

  it('writes the same sum as cropAt, in n, rounded down to even', () => {
    const p = 'clip((n-100)/15,0,1)';
    expect(cropExpr(moving, 'x')).toBe(
      `2*floor((920+248*${p}*${p}*(3-2*${p})+(-1030)*gte(n,300))/2)`,
    );
  });
});

describe('shiftCropPath', () => {
  const path: CropPath = {
    scaled: { width: 1215, height: 2160 },
    start: { x: 100, y: 0 },
    moves: [
      { startFrame: 50, frames: 30, dx: 60, dy: 0 },
      { startFrame: 200, frames: 0, dx: -40, dy: 0 },
    ],
  };

  it('shifted path equals the original at every frame', () => {
    const shifted = shiftCropPath(path, 70);
    for (let n = 0; n <= 300; n += 1) expect(cropAt(shifted, n)).toEqual(cropAt(path, n + 70));
  });

  it('shifted path renders (n+20), never --', () => {
    const x = cropExpr(shiftCropPath(path, 70), 'x');
    expect(x).toContain('(n+20)');
    expect(x).not.toContain('--');
  });

  it('a jump already behind the window prints gte(n,-K)', () => {
    expect(cropExpr(shiftCropPath(path, 210), 'x')).toContain('(-40)*gte(n,-10)');
  });
});
