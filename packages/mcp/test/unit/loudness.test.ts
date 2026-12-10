import { describe, expect, it } from 'vitest';
import { loudnessOf, type LoudnessTrack } from '../../src/domain/loudness.js';

describe('loudnessOf', () => {
  const track: LoudnessTrack = { stepMs: 100, db: [-40, -20, -20, -10] };

  it('averages power (not dB) over the steps a range touches', () => {
    expect(loudnessOf(track, { startMs: 100, endMs: 300 })).toBeCloseTo(-20, 5);
    expect(loudnessOf(track, { startMs: 200, endMs: 400 })).toBeCloseTo(-12.6, 1);
  });

  it('is undefined outside the track', () => {
    expect(loudnessOf(track, { startMs: 500, endMs: 700 })).toBeUndefined();
  });
});
