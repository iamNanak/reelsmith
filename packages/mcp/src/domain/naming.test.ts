import { describe, expect, it } from 'vitest';
import {
  planIdFromHash,
  reelFileName,
  sharePathFor,
  shouldSendProgress,
  takenReelNames,
} from './naming.js';

describe('reelFileName', () => {
  it('keeps the stem and switches to .mp4', () => {
    expect(reelFileName('/x/My Take.final.mov')).toBe('My Take.final.mp4');
    expect(reelFileName('/x/टेक')).toBe('टेक.mp4');
    expect(reelFileName('/x/.hidden')).toBe('.hidden.mp4');
  });
});

describe('planIdFromHash', () => {
  it('uses 16 hex characters', () => {
    expect(planIdFromHash('0123456789abcdef0123')).toBe('pl-0123456789abcdef');
  });
});

describe('shouldSendProgress', () => {
  it('sends the first update, then at most once a second', () => {
    expect(shouldSendProgress(undefined, { atMs: 0, percent: 0 })).toBe(true);
    expect(shouldSendProgress({ atMs: 0, percent: 0 }, { atMs: 400, percent: 10 })).toBe(false);
    expect(shouldSendProgress({ atMs: 0, percent: 0 }, { atMs: 1000, percent: 10 })).toBe(true);
  });

  it('always sends 100 % once', () => {
    expect(shouldSendProgress({ atMs: 0, percent: 90 }, { atMs: 10, percent: 100 })).toBe(true);
    expect(shouldSendProgress({ atMs: 0, percent: 100 }, { atMs: 10, percent: 100 })).toBe(false);
  });

  it('skips repeats of the same percent', () => {
    expect(shouldSendProgress({ atMs: 0, percent: 5 }, { atMs: 5000, percent: 5 })).toBe(false);
  });
});

describe('sharePathFor', () => {
  it('adds " share" before .mp4, after any copy number or canvas', () => {
    expect(sharePathFor('/r/take1.mp4')).toBe('/r/take1 share.mp4');
    expect(sharePathFor('/r/take1 (2).mp4')).toBe('/r/take1 (2) share.mp4');
    expect(sharePathFor('C:\\r\\take1 16x9.mp4')).toBe('C:\\r\\take1 16x9 share.mp4');
  });
});

describe('takenReelNames', () => {
  it('counts a part file, and a share copy as taking its reel name too', () => {
    const taken = takenReelNames(['a.mp4.part', 'take1 share.mp4', 'b.mp4']);
    expect([...taken].sort()).toEqual(
      ['a.mp4', 'a.mp4.part', 'b.mp4', 'take1 share.mp4', 'take1.mp4'].sort(),
    );
  });

  it('reads a share part file the same way', () => {
    expect(takenReelNames(['take1 (2) share.mp4.part']).has('take1 (2).mp4')).toBe(true);
  });
});
