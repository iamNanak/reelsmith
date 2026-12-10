import { describe, expect, it } from 'vitest';
import { boostFor, luminance, measureBackdrop, type Pixels } from './caption-backdrop.js';
import { scrimAlpha, scrimRegion } from './caption-scrim.js';
import type { CaptionLook } from './caption-paint.js';

const W = 360;
const H = 120;
const WHITE_INK = 1;

function frame(pixel: (x: number, y: number) => number): Pixels {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const v = pixel(x, y);
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

const ALL = { x: 0, y: 0, width: W, height: H };
const look = (kind: 'soft' | 'outline' | 'box') =>
  ({
    treatment:
      kind === 'box'
        ? { kind, shape: 'line', color: '#000000', radiusPx: 8, padX: 8, padY: 4 }
        : { kind },
  }) as unknown as CaptionLook;

describe('measureBackdrop', () => {
  it('needs no help for white ink on calm dark footage', () => {
    const backdrop = measureBackdrop(
      frame(() => 30),
      ALL,
      WHITE_INK,
    );
    expect(backdrop.busy).toBeCloseTo(0);
    expect(backdrop.boost).toBe(0);
    expect(scrimAlpha(backdrop, look('soft'))).toBe(0);
  });

  it('asks for help on bright or busy footage', () => {
    const bright = measureBackdrop(
      frame(() => 235),
      ALL,
      WHITE_INK,
    );
    expect(bright.contrast).toBeLessThan(1.3);
    expect(bright.boost).toBeGreaterThan(0.9);
    const stripes = measureBackdrop(
      frame((x) => (x % 2 === 0 ? 40 : 200)),
      ALL,
      WHITE_INK,
    );
    expect(stripes.busy).toBeGreaterThan(0.9);
    expect(stripes.boost).toBeGreaterThan(0.3);
  });

  it('scales the boost from 0 at the target contrast to 1 near 1.2:1', () => {
    expect(boostFor(4.5, 0)).toBe(0);
    expect(boostFor(1.2, 0)).toBe(1);
    expect(boostFor(4.5, 1)).toBeGreaterThan(0);
  });

  it('matches WCAG luminance', () => {
    expect(luminance(255, 255, 255)).toBeCloseTo(1);
    expect(luminance(0, 0, 0)).toBe(0);
  });
});

describe('scrimAlpha', () => {
  const needy = { contrast: 1.1, busy: 1, boost: 1 };

  it('is softer when the look already has an outline, none behind a line plate', () => {
    expect(scrimAlpha(needy, look('soft'))).toBeCloseTo(0.6);
    expect(scrimAlpha(needy, look('outline'))).toBeCloseTo(0.45);
    expect(scrimAlpha(needy, look('box'))).toBe(0);
  });
});

describe('scrimRegion', () => {
  it('is solid behind the text and fades to nothing at its edge', () => {
    const text = { x: 100, y: 100, width: 200, height: 60 };
    const frameSize = { width: 400, height: 300 };
    const region = scrimRegion({ text, fontPx: 40, frame: frameSize, alpha: 0.5, lightInk: true });
    if (region === undefined) throw new Error('no scrim');
    const alphaAt = (x: number, y: number) =>
      region.data[((y - region.box.y) * region.box.width + (x - region.box.x)) * 4 + 3];
    expect(alphaAt(200, 130)).toBe(128);
    expect(alphaAt(region.box.x, region.box.y)).toBe(0);
    expect(region.data[0]).toBe(0);
    expect(region.box.x).toBeGreaterThanOrEqual(0);
  });
});
