import { describe, expect, it } from 'vitest';
import { filesToPrune, HEIC_CACHE_MAX_BYTES, HEIC_CACHE_MAX_FILES } from './cache-prune.js';

const NOW = 10_000_000_000;
const HOUR = 60 * 60 * 1000;
const file = (name: string, mtimeMs: number, sizeBytes = 1) => ({ name, sizeBytes, mtimeMs });
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => file(`f${String(i)}.png`, 1000 + i));

describe('filesToPrune recent files', () => {
  const crowd = (mtimeMs: number) =>
    Array.from({ length: HEIC_CACHE_MAX_FILES + 1 }, (_, i) =>
      file(`r${String(i)}.png`, mtimeMs + i),
    );

  it('keeps a 2-hour-old file even over the limit', () => {
    expect(filesToPrune(crowd(NOW - 2 * HOUR), 'r9.png', NOW)).toEqual([]);
  });

  it('prunes a 25-hour-old file over the limit', () => {
    expect(filesToPrune(crowd(NOW - 25 * HOUR), 'r9.png', NOW)).toEqual(['r0.png']);
  });
});

describe('filesToPrune', () => {
  it('under both limits prunes nothing', () => {
    expect(filesToPrune(many(HEIC_CACHE_MAX_FILES), 'f5.png', NOW)).toEqual([]);
  });

  it('one file over the count limit prunes the oldest', () => {
    expect(filesToPrune(many(HEIC_CACHE_MAX_FILES + 1), 'f9.png', NOW)).toEqual(['f0.png']);
  });

  it('over the size limit prunes oldest first until under', () => {
    const third = Math.floor(HEIC_CACHE_MAX_BYTES / 3) + 1;
    const files = [file('a.png', 1, third), file('b.png', 2, third), file('c.png', 3, third)];
    expect(filesToPrune(files, 'c.png', NOW)).toEqual(['a.png']);
  });

  it('never returns keep, even when it is the oldest', () => {
    const files = [...many(HEIC_CACHE_MAX_FILES), file('keep.png', 1)];
    expect(filesToPrune(files, 'keep.png', NOW)).toEqual(['f0.png']);
  });

  it('prunes .part files older than an hour but not newer ones', () => {
    const files = [
      file('x.png.1-aa.part', NOW - HOUR - 1),
      file('y.png.2-bb.part', NOW - HOUR + 1000),
      file('z.png', NOW),
    ];
    expect(filesToPrune(files, 'z.png', NOW)).toEqual(['x.png.1-aa.part']);
  });
});
