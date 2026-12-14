import type { Analysis } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { LONG_SOURCE_MS, needsPicking, sourceSummary } from './pick-model.js';

const of = (durationMs: number, path = '/Users/me/Movies/sources/My talk.mp4') =>
  ({ media: { path, durationMs } }) as unknown as Analysis;

describe('needsPicking', () => {
  it('is true only past 180 s (analyze MAX_CLIP_MS)', () => {
    expect(LONG_SOURCE_MS).toBe(180_000);
    expect(needsPicking(of(180_000))).toBe(false);
    expect(needsPicking(of(180_001))).toBe(true);
    expect(needsPicking(of(30_000))).toBe(false);
  });
});

describe('sourceSummary', () => {
  it('names the file and its length in minutes and seconds', () => {
    expect(sourceSummary(of(42 * 60_000 + 7_400))).toBe('My talk.mp4 · 42:07');
  });

  it('shows hours for very long sources', () => {
    expect(sourceSummary(of(3_600_000 + 65_000, '/a/b.webm'))).toBe('b.webm · 1:01:05');
  });
});
