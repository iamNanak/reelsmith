import { describe, expect, it } from 'vitest';
import { closestKey, editDistance } from './did-you-mean.js';

describe('editDistance', () => {
  it('counts single-character edits', () => {
    expect(editDistance('caption', 'captions')).toBe(1);
    expect(editDistance('rnage', 'range')).toBe(2);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('same', 'same')).toBe(0);
  });
});

describe('closestKey', () => {
  const known = ['captions', 'canvases', 'range', 'reason', 'startMs'];

  it('suggests the nearest known key', () => {
    expect(closestKey('caption', known)).toBe('captions');
    expect(closestKey('rnage', known)).toBe('range');
  });

  it('allows up to a third of the key length for long keys', () => {
    expect(closestKey('fadeOutMsecs', ['fadeOutMs'])).toBe('fadeOutMs');
    expect(closestKey('fadeOutMilliseconds', ['fadeOutMs'])).toBeUndefined();
  });

  it('returns undefined when nothing is close', () => {
    expect(closestKey('banana', known)).toBeUndefined();
  });
});
