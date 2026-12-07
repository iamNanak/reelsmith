import { StyleProfileSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { buildProfile, DEFAULT_CAPTION_Y, type ReelMeasurement } from './build-profile.js';

const reel = (path: string, bpm?: number): ReelMeasurement => ({
  path,
  durationMs: 30_000,
  cutsMs: [10_000, 20_000],
  captions: {
    framesSampled: 4,
    bands: [0.6, 0.62, 0.64].map((y) => ({ centerFraction: y, heightFraction: 0.04, strength: 1 })),
  },
  music:
    bpm === undefined
      ? { present: false, periodicity: 0 }
      : { present: true, bpm, periodicity: 0.8 },
});

describe('buildProfile', () => {
  it('gives a schema-valid profile and warns about the guessed case', () => {
    const built = buildProfile({ id: 'c', name: 'C', reels: [reel('/a', 100), reel('/b', 104)] });
    expect(StyleProfileSchema.parse(built.profile)).toEqual({
      version: 1,
      id: 'c',
      name: 'C',
      reels: 2,
      cuts: { perMinute: 4, medianShotMs: 10_000 },
      captions: { yFraction: 0.62, case: 'mixed' },
      music: { present: true, bpm: 102 },
    });
    expect(built.warnings.map((issue) => issue.code)).toEqual(['CAPTION_CASE_UNKNOWN']);
  });

  it('uses OCR text facts and the default position when no captions are seen', () => {
    const bare = { ...reel('/a'), captions: { framesSampled: 8, bands: [] } };
    const built = buildProfile({
      id: 'c',
      name: 'C',
      reels: [bare],
      text: { case: 'upper', wordsPerLine: 3 },
    });
    expect(built.profile.captions).toEqual({
      yFraction: DEFAULT_CAPTION_Y,
      case: 'upper',
      wordsPerLine: 3,
    });
    expect(built.profile.music).toEqual({ present: false });
    expect(built.warnings.map((issue) => issue.code)).toEqual(['CAPTIONS_NOT_FOUND']);
  });
});
