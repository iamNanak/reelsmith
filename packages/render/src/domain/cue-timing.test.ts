import { describe, expect, it } from 'vitest';
import { cueFrameAt, planCue } from './cue-timing.js';
import type { CueMarkers } from './lottie-markers.js';

/** 30 fps Lottie: in = 12 frames (400 ms), hold frozen at 12, out = 15 frames (500 ms). */
const FROZEN: CueMarkers = {
  fps: 30,
  in: { startFrame: 0, durationFrames: 12 },
  hold: { startFrame: 12, durationFrames: 0 },
  out: { startFrame: 60, durationFrames: 15 },
};

const LOOPING: CueMarkers = { ...FROZEN, hold: { startFrame: 12, durationFrames: 6 } };

describe('planCue', () => {
  it('ends the entrance exactly when the word starts and exits after the word', () => {
    const cue = planCue(FROZEN, { startMs: 2000, endMs: 2400 });
    expect(cue).toMatchObject({ startMs: 1600, anchorStartMs: 2000, anchorEndMs: 2400 });
    expect(cue.endMs).toBe(2900);
  });

  it('starts at 0 and skips part of the entrance when the word is at the very start', () => {
    const cue = planCue(FROZEN, { startMs: 100, endMs: 500 });
    expect(cue.startMs).toBe(0);
    expect(cueFrameAt(cue, 0)).toBeCloseTo(9, 9); // 300 ms into the 400 ms entrance
  });
});

describe('cueFrameAt', () => {
  const cue = planCue(FROZEN, { startMs: 2000, endMs: 2400 });

  it('is undefined before and after the cue', () => {
    expect(cueFrameAt(cue, 1599)).toBeUndefined();
    expect(cueFrameAt(cue, 2900)).toBeUndefined();
  });

  it('plays the entrance at natural speed, including fractional frames', () => {
    expect(cueFrameAt(cue, 1600)).toBe(0);
    expect(cueFrameAt(cue, 1650)).toBeCloseTo(1.5, 9);
    expect(cueFrameAt(cue, 1999)).toBeCloseTo(11.97, 9);
  });

  it('freezes on the hold frame while the words are spoken', () => {
    expect(cueFrameAt(cue, 2000)).toBe(12);
    expect(cueFrameAt(cue, 2399)).toBe(12);
  });

  it('loops the hold stretch when it has a length', () => {
    const looping = planCue(LOOPING, { startMs: 2000, endMs: 3000 });
    expect(cueFrameAt(looping, 2100)).toBeCloseTo(15, 9);
    expect(cueFrameAt(looping, 2200)).toBeCloseTo(12, 9); // 6 frames = 200 ms, wraps
  });

  it('plays the exit at natural speed from the out marker', () => {
    expect(cueFrameAt(cue, 2400)).toBe(60);
    expect(cueFrameAt(cue, 2650)).toBeCloseTo(67.5, 9);
  });

  it('gives the same Lottie frame for the same output time at any video frame rate', () => {
    // ms-based: a 29.97 and a 60 fps render sampling 2100 ms both see frame 12.
    expect(cueFrameAt(cue, 2100)).toBe(12);
  });
});

describe('opening cues (hook card, decision 0013)', () => {
  const hook = planCue(FROZEN, { startMs: 0, endMs: 2750 }, { opening: true });

  it('starts at 0 ms already settled: the first frame is the end of `in`, not its start', () => {
    expect(hook).toMatchObject({ startMs: 0, anchorStartMs: 0, anchorEndMs: 2750 });
    expect(cueFrameAt(hook, 0)).toBe(12);
  });

  it('holds until the end time, then plays `out` at natural speed', () => {
    expect(cueFrameAt(hook, 2749)).toBe(12);
    expect(cueFrameAt(hook, 2750)).toBe(60);
    expect(cueFrameAt(hook, 2750 + 250)).toBeCloseTo(67.5, 9);
    expect(hook.endMs).toBe(3250);
    expect(cueFrameAt(hook, 3250)).toBeUndefined();
  });

  it('skips the entrance even when the anchor does not start at 0', () => {
    const late = planCue(FROZEN, { startMs: 1000, endMs: 2000 }, { opening: true });
    expect(late.startMs).toBe(1000);
    expect(cueFrameAt(late, 999)).toBeUndefined();
    expect(cueFrameAt(late, 1000)).toBe(12);
  });

  it('gives the same frame at the same ms for 24, 29.97 and 60 fps renders (edge case 18)', () => {
    for (const fps of [24, 30000 / 1001, 60]) {
      const frameMs = 1000 / fps;
      const atOut = Math.ceil(2750 / frameMs) * frameMs; // first video frame inside `out`
      const expected = 60 + ((atOut - 2750) * 30) / 1000;
      expect(cueFrameAt(hook, 0)).toBe(12);
      expect(cueFrameAt(hook, atOut)).toBeCloseTo(expected, 9);
    }
  });
});
