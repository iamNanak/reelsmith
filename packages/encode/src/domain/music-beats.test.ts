import type { Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { musicBeatTimes, planMusicBeats, snapToBeat } from './music-beats.js';

// 120 bpm: a beat every 500 ms, the first at 100 ms; the processed file is 2 s long.
const track = { bpm: 120, firstBeatMs: 100, durationMs: 2000 };

describe('musicBeatTimes', () => {
  it('lists the beats of one pass from the first beat', () => {
    expect(musicBeatTimes({ track, fit: 'loop', reelMs: 1500 })).toEqual([100, 600, 1100]);
  });

  it('restarts the grid where a looped track starts over', () => {
    expect(musicBeatTimes({ track, fit: 'loop', reelMs: 4700 })).toEqual([
      100, 600, 1100, 1600, 2100, 2600, 3100, 3600, 4100, 4600,
    ]);
    const odd = { bpm: 100, firstBeatMs: 0, durationMs: 1000 };
    expect(musicBeatTimes({ track: odd, fit: 'loop', reelMs: 2500 })).toEqual([
      0, 600, 1000, 1600, 2000,
    ]);
  });

  it('has no beats after a trimmed track ends', () => {
    expect(musicBeatTimes({ track, fit: 'trim', reelMs: 4700 })).toEqual([100, 600, 1100, 1600]);
  });

  it('rounds fractional beat times to whole ms', () => {
    const fast = { bpm: 128, firstBeatMs: 10, durationMs: 60_000 };
    expect(musicBeatTimes({ track: fast, fit: 'loop', reelMs: 1000 })).toEqual([10, 479, 948]);
  });

  it('is empty for an empty reel or a broken track', () => {
    expect(musicBeatTimes({ track, fit: 'loop', reelMs: 0 })).toEqual([]);
    expect(musicBeatTimes({ track: { ...track, bpm: 0 }, fit: 'loop', reelMs: 900 })).toEqual([]);
  });
});

describe('planMusicBeats', () => {
  // Source 0–1000 kept, 1000–2000 cut, 2000–3500 kept: output is 2.5 s long.
  const timeline: Timeline = {
    durationMs: 2500,
    segments: [
      { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
      { sourceStartMs: 2000, sourceEndMs: 3500, outputStartMs: 1000 },
    ],
    words: [],
  };

  it('maps each output beat back to the source moment on screen', () => {
    expect(planMusicBeats(timeline, { track, fit: 'loop' })).toEqual([
      { outputMs: 100, sourceMs: 100 },
      { outputMs: 600, sourceMs: 600 },
      { outputMs: 1100, sourceMs: 2100 },
      { outputMs: 1600, sourceMs: 2600 },
      { outputMs: 2100, sourceMs: 3100 },
    ]);
  });
});

describe('snapToBeat', () => {
  const beats = [100, 600, 1100];

  it('moves a time onto the nearest beat inside the window', () => {
    expect(snapToBeat(540, beats)).toBe(600);
    expect(snapToBeat(690, beats)).toBe(600);
    expect(snapToBeat(1100, beats)).toBe(1100);
  });

  it('leaves a time with no beat close enough alone', () => {
    expect(snapToBeat(350, beats)).toBe(350);
    expect(snapToBeat(5000, beats)).toBe(5000);
    expect(snapToBeat(350, [])).toBe(350);
  });

  it('takes a custom window', () => {
    expect(snapToBeat(350, beats, 250)).toBe(100);
    expect(snapToBeat(590, beats, 5)).toBe(590);
  });
});
