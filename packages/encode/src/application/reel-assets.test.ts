import { err, ok, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { frameSpans } from '../domain/frame-spans.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import { prepareSounds, resolveGrade } from './reel-assets.js';

const assets: AssetLibrary = {
  lutPath: (id) =>
    id === 'warm'
      ? ok('/a/luts/warm.cube')
      : err({ code: 'LUT_UNKNOWN', message: `There is no colour look (LUT) "${id}".` }),
  sound: (id) => {
    if (id === 'whoosh') return ok({ path: '/a/sfx/whoosh.wav' });
    if (id === 'gone') return err({ code: 'SFX_MISSING', message: 'file is missing.' });
    return err({ code: 'SFX_UNKNOWN', message: `There is no sound effect "${id}".` });
  },
};

describe('resolveGrade', () => {
  const word = (i: number, startMs: number, endMs: number) => ({
    i,
    text: `w${String(i)}`,
    emphasis: false,
    source: { startMs, endMs },
    output: { startMs, endMs },
  });
  const placement = {
    rate: { num: 25, den: 1 },
    frameCount: 100,
    timeline: {
      durationMs: 4000,
      segments: [{ sourceStartMs: 0, sourceEndMs: 4000, outputStartMs: 0 }],
      words: [word(0, 0, 400), word(1, 1000, 2000), word(2, 3800, 4000)],
    },
  };
  const ranged = (lutId: string, startWord: number, strength = 1) => ({
    anchor: { startWord, endWord: startWord },
    lutId,
    strength,
  });

  it('finds the LUT file and keeps the strength', () => {
    expect(resolveGrade(assets, { lutId: 'warm', strength: 0.6 }, placement)).toEqual(
      ok({ lutPath: '/a/luts/warm.cube', strength: 0.6 }),
    );
    expect(resolveGrade(assets, undefined, placement)).toEqual(ok(undefined));
  });

  it('checks the id even at strength 0, but adds no grade', () => {
    expect(resolveGrade(assets, { lutId: 'warm', strength: 0 }, placement)).toEqual(ok(undefined));
    const unknown = resolveGrade(assets, { lutId: 'teal', strength: 0 }, placement);
    expect(unknown.ok ? undefined : unknown.error.code).toBe('LUT_UNKNOWN');
  });

  it('places ranges on the frame grid, even with a base at strength 0', () => {
    const grade = { lutId: 'warm', strength: 0, ranges: [ranged('warm', 1, 0.5)] };
    expect(resolveGrade(assets, grade, placement)).toEqual(
      ok({
        lutPath: '/a/luts/warm.cube',
        strength: 0,
        ranges: [
          {
            lutPath: '/a/luts/warm.cube',
            strength: 0.5,
            fadeInFrom: 13,
            fullFrom: 25,
            fullTo: 50,
            endBefore: 63,
          },
        ],
      }),
    );
  });

  it('clips a range at the reel start and end', () => {
    const grade = { lutId: 'warm', strength: 0, ranges: [ranged('warm', 0), ranged('warm', 2)] };
    const result = resolveGrade(assets, grade, placement);
    const ranges = result.ok ? result.value?.ranges : undefined;
    expect(ranges?.map((r) => [r.fadeInFrom, r.fullFrom, r.fullTo, r.endBefore])).toEqual([
      [0, 0, 10, 23],
      [83, 95, 100, 100],
    ]);
  });

  it('skips a range at strength 0, and fails on an unknown range LUT', () => {
    const quiet = { lutId: 'warm', strength: 0, ranges: [ranged('warm', 1, 0)] };
    expect(resolveGrade(assets, quiet, placement)).toEqual(ok(undefined));
    const unknown = resolveGrade(
      assets,
      { lutId: 'warm', strength: 1, ranges: [ranged('teal', 1)] },
      placement,
    );
    expect(unknown.ok ? undefined : unknown.error.code).toBe('LUT_UNKNOWN');
  });
});

describe('prepareSounds', () => {
  const rate = { num: 30, den: 1 };
  const timeline: Timeline = {
    durationMs: 2000,
    segments: [
      { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
      { sourceStartMs: 2000, sourceEndMs: 3000, outputStartMs: 1000 },
    ],
    words: [],
  };
  const plan = frameSpans(timeline.segments, { rate, sampleRate: 48_000 });
  const sfx = (id: string, trackId: string, atMs: number) => ({ id, trackId, atMs, gainDb: -6 });

  it('places found sounds and turns every problem into a warning', () => {
    const result = prepareSounds(assets, {
      sfx: [
        sfx('s1', 'whoosh', 2500),
        sfx('s2', 'boom', 100),
        sfx('s3', 'gone', 200),
        sfx('s4', 'whoosh', 1500),
      ],
      timeline,
      plan,
      rate,
    });
    expect(result.sounds).toEqual([
      { id: 's1', path: '/a/sfx/whoosh.wav', startSample: 72_000, gainDb: -6, sourceMs: 2500 },
    ]);
    expect(result.warnings.map((w) => w.code)).toEqual(['SFX_UNKNOWN', 'SFX_MISSING', 'SFX_CUT']);
    expect(result.warnings[0]?.message).toBe(
      'Sound "s2" was left out: There is no sound effect "boom".',
    );
    expect(result.warnings[2]?.message).toBe('Sound "s4" starts inside a cut, so it was left out.');
  });

  it('does nothing without sfx', () => {
    expect(prepareSounds(assets, { timeline, plan, rate })).toEqual({ sounds: [], warnings: [] });
  });
});
