import { describe, expect, it } from 'vitest';
import { stageFace } from './stage-face.js';

const toFrame = (p: { x: number; y: number }) => ({ x: p.x * 1080, y: p.y * 1920 });

describe('stageFace', () => {
  it('takes the median centre, a high top and a low bottom of the face boxes', () => {
    const samples = [0.3, 0.4, 0.5].map((x, k) => ({
      atMs: k * 100,
      box: { x, y: 0.2 + k * 0.01, w: 0.2, h: 0.1 },
    }));
    const face = stageFace([...samples, { atMs: 400 }], toFrame);
    expect(face?.cx).toBeCloseTo(0.5 * 1080);
    expect(face?.top).toBeCloseTo(0.2 * 1920);
    expect(face?.bottom).toBeCloseTo(0.32 * 1920);
  });

  it('is unknown with no face in the track', () => {
    expect(stageFace([{ atMs: 0 }], toFrame)).toBeUndefined();
  });
});
