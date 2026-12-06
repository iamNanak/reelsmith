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
