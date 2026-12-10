import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hookDesignedCentreY, hookFaceBox } from '../src/domain/hook-design.js';

const PILLS = new URL('./fixtures/static-style/presets-fixture/hooks/pills.json', import.meta.url);
const template: unknown = JSON.parse(readFileSync(PILLS, 'utf8'));

describe('hookDesignedCentreY', () => {
  it('is the baselines midpoint less half the ascent (pills: 995 − 36)', () => {
    expect(hookDesignedCentreY(template, 3)).toBe(959);
  });

  it('uses line-1 and line-<maxLines> only', () => {
    expect(hookDesignedCentreY(template, 2)).toBe((863 + 995) / 2 - 36);
  });

  it('reads slide-in lines where they settle (Mural pills: baselines 870 and 1134)', () => {
    const mural = new URL('../../../styles/mural/hooks/pills.json', import.meta.url);
    const lottie: unknown = JSON.parse(readFileSync(mural, 'utf8'));
    // Keyframes 894 → 870 by the hold; the plates settle at 828–1092 (centre 960).
    expect(hookDesignedCentreY(lottie, 3)).toBe((870 + 1134) / 2 - 36);
  });

  it('is undefined when a line layer is missing', () => {
    expect(hookDesignedCentreY(template, 4)).toBeUndefined();
    expect(hookDesignedCentreY({ layers: [] }, 3)).toBeUndefined();
  });
});

/** Source fractions → a 1000 × 2000 frame, everywhere alike. */
const toFrame = (point: { x: number; y: number }) => ({ x: point.x * 1000, y: point.y * 2000 });
const box = (y: number) => ({ x: 0.4, y, w: 0.2, h: 0.1 });

describe('hookFaceBox', () => {
  const base = { fromMs: 0, toMs: 3000, toOutputMs: (ms: number) => ms, toFrame };

  it('takes the median of each edge while the hook shows, head room included', () => {
    const samples = [
      { atMs: 0, box: box(0.3) },
      { atMs: 1000, box: box(0.32) },
      { atMs: 2000, box: box(0.9) },
      { atMs: 2500, box: box(0.31) },
      { atMs: 2600 },
      { atMs: 5000, box: box(0.1) },
    ];
    const face = hookFaceBox({ ...base, samples });
    // Median top 0.315 − 0.42 × 0.1 head room = 0.273 → row 546; bottom 0.415 → row 830.
    expect(face?.x).toBeCloseTo(400);
    expect(face?.y).toBeCloseTo(546);
    expect(face?.width).toBeCloseTo(200);
    expect((face?.y ?? 0) + (face?.height ?? 0)).toBeCloseTo(830);
  });

  it('skips cut moments, and is undefined when no face shows during the hook', () => {
    const toOutputMs = (ms: number) => (ms < 1000 ? ms : undefined);
    const samples = [
      { atMs: 1500, box: box(0.3) },
      { atMs: 4000, box: box(0.3) },
    ];
    expect(hookFaceBox({ ...base, toOutputMs, samples })).toBeUndefined();
    expect(hookFaceBox({ ...base, samples: [{ atMs: 100 }] })).toBeUndefined();
  });
});
