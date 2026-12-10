import { describe, expect, it } from 'vitest';
import { coverSource } from './image-cover.js';

const landscape = { width: 1600, height: 900 };
const tall = { width: 1080, height: 1920 };

describe('coverSource', () => {
  it('draws the whole picture without a cover', () => {
    expect(coverSource(landscape, tall, undefined)).toEqual({
      x: 0,
      y: 0,
      width: 1600,
      height: 900,
    });
  });

  it('crops a wide picture to the tall box, centred, never stretching it', () => {
    const src = coverSource(landscape, tall, { zoom: 1, x: 0.5, y: 0.5 });
    expect(src.height).toBe(900);
    expect(src.width / src.height).toBeCloseTo(1080 / 1920, 6);
    expect(src.x + src.width / 2).toBeCloseTo(800, 6);
  });

  it('crops a tall picture to a wide box from top to bottom by y', () => {
    const top = coverSource(tall, landscape, { zoom: 1, x: 0.5, y: 0 });
    const bottom = coverSource(tall, landscape, { zoom: 1, x: 0.5, y: 1 });
    expect(top).toMatchObject({ x: 0, y: 0, width: 1080 });
    expect(bottom.y + bottom.height).toBeCloseTo(1920, 6);
  });

  it('zooms in around the placed point and pans only inside the picture', () => {
    const zoomed = coverSource(landscape, landscape, { zoom: 1.25, x: 0.5, y: 0.5 });
    expect(zoomed).toEqual({ x: 160, y: 90, width: 1280, height: 720 });
    const right = coverSource(landscape, landscape, { zoom: 1.25, x: 1, y: 0.5 });
    expect(right.x + right.width).toBe(1600);
    const past = coverSource(landscape, landscape, { zoom: 0.5, x: 4, y: -2 });
    expect(past).toEqual({ x: 0, y: 0, width: 1600, height: 900 });
  });
});
