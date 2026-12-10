import { describe, expect, it } from 'vitest';
import { clickTrack, seeded } from '../../test/synthetic.js';
import { measureBeatGrid } from './beat-grid.js';

const sampleRate = 22_050;
const hop = 128;

describe('measureBeatGrid', () => {
  it.each([
    { bpm: 120, offsetMs: 0 },
    { bpm: 128, offsetMs: 180 },
    { bpm: 99, offsetMs: 412 },
    { bpm: 174, offsetMs: 95 },
  ])('finds the first beat of a $bpm bpm click at $offsetMs ms', ({ bpm, offsetMs }) => {
    const pcm = clickTrack({ bpm, seconds: 20, sampleRate, offsetMs });
    const grid = measureBeatGrid(pcm, { bpm, hop });
    expect(grid).toBeDefined();
    expect(Math.abs((grid?.firstBeatMs ?? 0) - offsetMs)).toBeLessThanOrEqual(8);
    expect(Math.abs((grid?.bpm ?? 0) - bpm)).toBeLessThan(0.1);
    expect(grid?.strength).toBeGreaterThan(1.5);
  });

  it('refines a tempo estimate that is a little off', () => {
    const pcm = clickTrack({ bpm: 121.3, seconds: 30, sampleRate, offsetMs: 250 });
    const grid = measureBeatGrid(pcm, { bpm: 120, hop });
    expect(Math.abs((grid?.bpm ?? 0) - 121.3)).toBeLessThan(0.1);
    expect(Math.abs((grid?.firstBeatMs ?? 0) - 250)).toBeLessThanOrEqual(10);
  });

  it('keeps the estimate octave (never jumps to half or double time)', () => {
    const pcm = clickTrack({ bpm: 120, seconds: 20, sampleRate });
    const grid = measureBeatGrid(pcm, { bpm: 60, hop });
    expect(Math.abs((grid?.bpm ?? 0) - 60)).toBeLessThan(1.5);
  });

  it('first beat is under one beat long, even for a late start', () => {
    const pcm = clickTrack({ bpm: 120, seconds: 20, sampleRate, offsetMs: 1700 });
    const grid = measureBeatGrid(pcm, { bpm: 120, hop });
    expect(Math.abs((grid?.firstBeatMs ?? 0) - 200)).toBeLessThanOrEqual(8);
  });

  it('reports a weak grid for noise and nothing for silence', () => {
    const random = seeded(4);
    const samples = Float32Array.from({ length: sampleRate * 10 }, () => (random() - 0.5) * 0.5);
    const noise = measureBeatGrid({ samples, sampleRate }, { bpm: 120, hop });
    expect(noise?.strength).toBeLessThan(1.5);
    const silence = { samples: new Float32Array(sampleRate * 5), sampleRate };
    expect(measureBeatGrid(silence, { bpm: 120, hop })).toBeUndefined();
    expect(measureBeatGrid(clickTrack({ bpm: 120, seconds: 5, sampleRate }), { bpm: 0 })).toBe(
      undefined,
    );
  });
});
