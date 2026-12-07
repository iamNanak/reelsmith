import { describe, expect, it } from 'vitest';
import type { CropPoint } from './crop-path.js';
import { followCrop, type FollowInput } from './follow-crop.js';

/** One axis moves (x, 0–2000); y stays 0. Dead zone ±100 px; ease 15, confirm 8, min 8. */
function input(xs: readonly number[], runs?: FollowInput['runs']): FollowInput {
  return {
    wanted: xs.map((x): CropPoint => ({ x, y: 0 })),
    runs: runs ?? [{ start: 0, end: xs.length }],
    limit: { x: 2000, y: 0 },
    zone: { x: 100, y: 100 },
    timing: { ease: 15, confirm: 8, minEase: 8 },
  };
}

const fill = (count: number, x: number): number[] => Array.from({ length: count }, () => x);

describe('followCrop', () => {
  it('starts on the first wanted position, snapped to even pixels', () => {
    expect(followCrop(input(fill(30, 501)))).toEqual({ start: { x: 502, y: 0 }, moves: [] });
  });

  it('holds still while the face drifts inside the dead zone', () => {
    const drift = Array.from({ length: 90 }, (_, k) => 500 + 90 * Math.sin(k / 5));
    expect(followCrop(input(drift)).moves).toEqual([]);
  });

  it('ignores a blip shorter than the confirm window', () => {
    const blip = [...fill(30, 500), ...fill(5, 900), ...fill(30, 500)];
    expect(followCrop(input(blip)).moves).toEqual([]);
  });

  it('eases over `ease` frames to where the face is when the move ends', () => {
    const shift = [...fill(30, 500), ...fill(60, 900)];
    expect(followCrop(input(shift)).moves).toEqual([
      { startFrame: 30, frames: 15, dx: 400, dy: 0 },
    ]);
  });

  it('looks ahead: a face walking away gets one ease to its later position', () => {
    const walk = [...fill(20, 500), ...Array.from({ length: 40 }, (_, k) => 500 + 20 * k)];
    const { moves } = followCrop(input(walk));
    expect(moves[0]).toMatchObject({ frames: 15 });
    expect(moves[0]?.dx).toBeGreaterThan(200);
  });

  it('jumps at a cut instead of easing across it', () => {
    const xs = [...fill(30, 500), ...fill(30, 1500)];
    const runs = [
      { start: 0, end: 30 },
      { start: 30, end: 60 },
    ];
    expect(followCrop(input(xs, runs)).moves).toEqual([
      { startFrame: 30, frames: 0, dx: 1000, dy: 0 },
    ]);
  });

  it('keeps the crop over a cut when the face is still inside the dead zone', () => {
    const xs = [...fill(30, 500), ...fill(30, 560)];
    const runs = [
      { start: 0, end: 30 },
      { start: 30, end: 60 },
    ];
    expect(followCrop(input(xs, runs)).moves).toEqual([]);
  });

  it('waits for the next cut when a move would not finish before it', () => {
    const xs = [...fill(25, 500), ...fill(5, 900), ...fill(30, 900)];
    const runs = [
      { start: 0, end: 30 },
      { start: 30, end: 60 },
    ];
    expect(followCrop(input(xs, runs)).moves).toEqual([
      { startFrame: 30, frames: 0, dx: 400, dy: 0 },
    ]);
  });

  it('shortens the last move of the reel, or drops it when too short', () => {
    const late = [...fill(30, 500), ...fill(10, 900)];
    expect(followCrop(input(late)).moves).toEqual([{ startFrame: 30, frames: 10, dx: 400, dy: 0 }]);
    const tooLate = [...fill(30, 500), ...fill(5, 900)];
    expect(followCrop(input(tooLate)).moves).toEqual([]);
  });

  it('never leaves the frame: targets are clamped to 0 and the limit', () => {
    const edge = [...fill(30, 1000), ...fill(30, 2600), ...fill(30, -300)];
    const { start, moves } = followCrop(input(edge));
    const ends = moves.reduce<number[]>((at, m) => [...at, (at.at(-1) ?? start.x) + m.dx], []);
    expect(ends).toEqual([2000, 0]);
  });

  it('follows the vertical axis the same way', () => {
    const wanted = [...fill(30, 100), ...fill(30, 700)].map((y) => ({ x: 0, y }));
    const moves = followCrop({
      ...input([]),
      wanted,
      runs: [{ start: 0, end: 60 }],
      limit: { x: 0, y: 840 },
    }).moves;
    expect(moves).toEqual([{ startFrame: 30, frames: 15, dx: 0, dy: 600 }]);
  });
});
