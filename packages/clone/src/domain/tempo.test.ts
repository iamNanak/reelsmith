import { describe, expect, it } from 'vitest';
import { clickTrack, randomBursts, seeded } from '../../test/synthetic.js';
import { combineMusic } from './music.js';
import { estimateTempo, normalisedAutocorrelation, onsetEnvelope } from './tempo.js';

const sampleRate = 11_025;

describe('estimateTempo', () => {
  it.each([70, 90, 100, 120, 128, 150])('hears a steady beat at %s bpm', (bpm) => {
    const estimate = estimateTempo(clickTrack({ bpm, seconds: 20, sampleRate }));
    expect(estimate.present).toBe(true);
    expect(Math.abs((estimate.bpm ?? 0) - bpm)).toBeLessThan(2);
  });

  it('reports no music for silence', () => {
    const silence = { samples: new Float32Array(sampleRate * 10), sampleRate };
    expect(estimateTempo(silence)).toEqual({ present: false, periodicity: 0 });
  });

  it('reports no music for steady noise', () => {
    const random = seeded(2);
    const samples = Float32Array.from({ length: sampleRate * 10 }, () => (random() - 0.5) * 0.5);
    expect(estimateTempo({ samples, sampleRate }).present).toBe(false);
  });

  it('reports no music for irregular bursts (speech-like rhythm)', () => {
    const estimate = estimateTempo(randomBursts({ perSecond: 4, seconds: 20, sampleRate }));
    expect(estimate.present).toBe(false);
    expect(estimate.periodicity).toBeLessThan(0.3);
  });

  it('reports no music for a clip too short to hold two slow beats', () => {
    expect(estimateTempo(clickTrack({ bpm: 120, seconds: 2, sampleRate })).present).toBe(false);
  });

  it('builds an envelope with one frame per hop', () => {
    const pcm = clickTrack({ bpm: 120, seconds: 2, sampleRate });
    expect(onsetEnvelope(pcm)).toHaveLength(Math.floor((2 * sampleRate) / 256));
  });

  it('autocorrelation is 1 at lag 0 and 0 for a flat envelope', () => {
    expect(normalisedAutocorrelation([1, 3, 1, 3, 1, 3], 2)[0]).toBe(1);
    expect(normalisedAutocorrelation([2, 2, 2], 1)).toEqual([0, 0]);
  });
});

describe('combineMusic', () => {
  it('uses the median bpm of the reels with a beat', () => {
    const reels = [
      { present: true, bpm: 118, periodicity: 0.6 },
      { present: true, bpm: 122, periodicity: 0.6 },
      { present: false, periodicity: 0.1 },
    ];
    expect(combineMusic(reels)).toEqual({ present: true, bpm: 120 });
  });

  it('is absent when most reels have no beat', () => {
    const reels = [
      { present: true, bpm: 100, periodicity: 0.5 },
      { present: false, periodicity: 0.1 },
      { present: false, periodicity: 0 },
    ];
    expect(combineMusic(reels)).toEqual({ present: false });
    expect(combineMusic([])).toEqual({ present: false });
  });
});
