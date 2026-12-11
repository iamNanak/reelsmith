import { describe, expect, it } from 'vitest';
import {
  nearestPicture,
  stageDest,
  stagePlace,
  stagePoint,
  stageView,
  stageWindows,
} from './stage-layout.js';

const size = { width: 1080, height: 1920 };

describe('stagePlace', () => {
  it('keeps an asked place and otherwise alternates centre 60 % and right 45 %', () => {
    const asked = { position: 'left' as const, scale: 0.5 };
    expect(stagePlace(asked, 3)).toBe(asked);
    expect(stagePlace(undefined, 0)).toEqual({ position: 'center', scale: 0.6 });
    expect(stagePlace(undefined, 1)).toEqual({ position: 'right', scale: 0.45 });
    expect(stagePlace(undefined, 2)).toEqual({ position: 'center', scale: 0.6 });
  });
});

describe('stageDest and stageView', () => {
  it('stands the shrunk frame on the bottom edge, centred or flush right', () => {
    expect(stageDest({ position: 'center', scale: 0.6 }, size)).toEqual({
      x: 216,
      y: 768,
      width: 648,
      height: 1152,
    });
    const right = stageDest({ position: 'right', scale: 0.5 }, size);
    expect(right.x + right.width).toBe(1080);
    expect(right.y + right.height).toBe(1920);
  });

  it('gives a view whose frame corners land on the dest corners', () => {
    const place = { position: 'right' as const, scale: 0.45 };
    const view = stageView(place, size);
    const dest = stageDest(place, size);
    // drawImage maps view → (0,0,W,H): frame point p lands at (p - view) * W / view.width.
    const land = (x: number, y: number) => ({
      x: ((x - view.x) * size.width) / view.width,
      y: ((y - view.y) * size.height) / view.height,
    });
    expect(land(0, 0).x).toBeCloseTo(dest.x);
    expect(land(0, 0).y).toBeCloseTo(dest.y);
    expect(land(1080, 1920).x).toBeCloseTo(dest.x + dest.width);
    expect(land(1080, 1920).y).toBeCloseTo(1920);
  });

  it('moves a frame point with the speaker', () => {
    const place = { position: 'center' as const, scale: 0.6 };
    expect(stagePoint(place, size, { x: 540, y: 0 })).toEqual({ x: 540, y: 768 });
  });
});

describe('stageWindows', () => {
  it('leads and holds a little, but never into the stage before or after', () => {
    const windows = stageWindows([
      { startMs: 5_000, endMs: 7_000 },
      { startMs: 1_000, endMs: 3_000 },
      { startMs: 3_100, endMs: 4_000 },
    ]);
    expect(windows).toEqual([
      { startMs: 4_800, endMs: 7_600 },
      { startMs: 800, endMs: 3_100 },
      { startMs: 3_100, endMs: 4_600 },
    ]);
  });
});

describe('nearestPicture', () => {
  const at = (startMs: number, endMs: number) => ({ startMs, endMs });

  it('takes the picture nearest in time, the earlier on a tie, none without pictures', () => {
    const pictures = [
      { path: '/a.jpg', window: at(0, 1_000) },
      { path: '/b.jpg', window: at(5_000, 6_000) },
      { path: '/c.jpg', window: at(9_000, 9_500) },
    ];
    expect(nearestPicture(at(3_000, 4_000), pictures)).toBe('/b.jpg');
    expect(nearestPicture(at(2_000, 4_000), pictures)).toBe('/a.jpg');
    expect(nearestPicture(at(5_500, 5_800), pictures)).toBe('/b.jpg');
    expect(nearestPicture(at(0, 1), [])).toBeUndefined();
  });
});
