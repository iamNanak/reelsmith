import { describe, expect, it } from 'vitest';
import { matchPath } from './http-kit.js';
import { parseRange } from './media.js';

describe('parseRange', () => {
  it('reads open, closed and suffix ranges', () => {
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
  });

  it('means the whole file without a header', () => {
    expect(parseRange(undefined, 100)).toBeUndefined();
  });

  it('rejects unsatisfiable or malformed ranges', () => {
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('bytes=5-2', 100)).toBe('invalid');
    expect(parseRange('bytes=-', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
    expect(parseRange('bytes=0-1,4-5', 100)).toBe('invalid');
  });
});

describe('matchPath', () => {
  it('captures named parts and rejects other shapes', () => {
    expect(matchPath('/api/jobs/:id/events', '/api/jobs/j%201/events')).toEqual({ id: 'j 1' });
    expect(matchPath('/api/jobs/:id', '/api/jobs/j1/events')).toBeUndefined();
    expect(matchPath('/api/open', '/api/close')).toBeUndefined();
  });
});
