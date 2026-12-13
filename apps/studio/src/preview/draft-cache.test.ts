import { describe, expect, it } from 'vitest';
import { createDraftCache, type CachedDraft } from './draft-cache.js';

const entry = (planId: string, key: string, size: number): CachedDraft => ({
  key,
  planId,
  startSec: 0,
  bytes: new ArrayBuffer(size),
});

describe('draft cache', () => {
  it('returns what was put and counts its bytes', () => {
    const cache = createDraftCache({ maxBytes: 100 });
    cache.put(entry('p1', 'k1', 10));
    expect(cache.get('k1')?.planId).toBe('p1');
    expect(cache.get('missing')).toBeUndefined();
    expect(cache.bytes).toBe(10);
  });

  it('plans beyond the last 3 are evicted first', () => {
    const cache = createDraftCache({ maxBytes: 15 });
    cache.put(entry('p1', 'k1', 4));
    cache.put(entry('p2', 'k2', 4));
    cache.put(entry('p3', 'k3', 4));
    cache.get('k1'); // p1 is now the most recently used entry, but its plan is the oldest
    cache.put(entry('p4', 'k4', 4)); // 16 bytes > 15
    expect(cache.get('k1')).toBeUndefined();
    expect([cache.get('k2'), cache.get('k3'), cache.get('k4')].map((e) => e?.key)).toEqual([
      'k2',
      'k3',
      'k4',
    ]);
  });

  it('over the byte limit the least recently used goes', () => {
    const cache = createDraftCache({ maxBytes: 10 });
    cache.put(entry('p1', 'k1', 4));
    cache.put(entry('p1', 'k2', 4));
    cache.get('k1');
    cache.put(entry('p1', 'k3', 4)); // 12 bytes > 10
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.get('k1')).toBeDefined();
    expect(cache.get('k3')).toBeDefined();
    expect(cache.bytes).toBe(8);
  });

  it('putting a key again replaces it without double counting', () => {
    const cache = createDraftCache({ maxBytes: 100 });
    cache.put(entry('p1', 'k1', 10));
    cache.put(entry('p1', 'k1', 6));
    expect(cache.bytes).toBe(6);
  });

  it('forgets a deleted window and its bytes', () => {
    const cache = createDraftCache({ maxBytes: 100 });
    cache.put(entry('p1', 'k1', 10));
    cache.delete('k1');
    cache.delete('k-unknown');
    expect(cache.get('k1')).toBeUndefined();
    expect(cache.bytes).toBe(0);
  });
});
