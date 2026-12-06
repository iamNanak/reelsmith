import { describe, expect, it } from 'vitest';
import { graphemeCount, graphemes, hasRtl, scriptsIn } from './scripts.js';

describe('graphemes', () => {
  it('keeps Devanagari conjuncts and vowel signs whole', () => {
    // "क्ष" is क + virama + ष: one visible cluster, three code points.
    expect(graphemes('क्षत्रिय')).toEqual(['क्ष', 'त्रि', 'य']);
    expect(graphemeCount('किसी')).toBe(2);
  });

  it('keeps emoji sequences whole', () => {
    expect(graphemes('hi 👋🏽!')).toEqual(['h', 'i', ' ', '👋🏽', '!']);
    expect(graphemeCount('👨‍👩‍👧')).toBe(1);
  });
});

describe('scriptsIn', () => {
  it('names each script used', () => {
    expect(scriptsIn('store')).toEqual(new Set(['latin']));
    expect(scriptsIn('किसी store')).toEqual(new Set(['devanagari', 'latin']));
    expect(scriptsIn('🔥 deal')).toEqual(new Set(['emoji', 'latin']));
    expect(scriptsIn('100%')).toEqual(new Set());
  });

  it('flags right-to-left scripts', () => {
    expect(scriptsIn('مرحبا')).toEqual(new Set(['arabic']));
    expect(scriptsIn('שלום')).toEqual(new Set(['hebrew']));
  });
});

describe('hasRtl', () => {
  it('is true only for Arabic or Hebrew letters', () => {
    expect(hasRtl('hello मरहबा')).toBe(false);
    expect(hasRtl('hello مرحبا')).toBe(true);
    expect(hasRtl('שלום')).toBe(true);
  });
});
