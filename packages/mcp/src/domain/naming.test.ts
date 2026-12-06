import { describe, expect, it } from 'vitest';
import { nextFreeName, planIdFromHash, reelFileName, shouldSendProgress } from './naming.js';

describe('reelFileName', () => {
  it('keeps the stem and switches to .mp4', () => {
    expect(reelFileName('/x/My Take.final.mov')).toBe('My Take.final.mp4');
    expect(reelFileName('/x/टेक')).toBe('टेक.mp4');
    expect(reelFileName('/x/.hidden')).toBe('.hidden.mp4');
  });
});

describe('nextFreeName', () => {
  it('numbers duplicates from 2', () => {
    expect(nextFreeName('take1.mp4', new Set())).toBe('take1.mp4');
    expect(nextFreeName('take1.mp4', new Set(['take1.mp4', 'take1 (2).mp4']))).toBe(
      'take1 (3).mp4',
    );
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
