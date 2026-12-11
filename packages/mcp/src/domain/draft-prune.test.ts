import { describe, expect, it } from 'vitest';
import {
  DRAFT_CACHE_MAX_FILES,
  DRAFT_MAX_AGE_MS,
  draftsToPrune,
  staleDrafts,
  type DraftFile,
} from './draft-prune.js';

const MIB = 1024 ** 2;

describe('draftsToPrune', () => {
  it('drops the oldest draft and its meta past the file limit', () => {
    const files: DraftFile[] = Array.from({ length: DRAFT_CACHE_MAX_FILES + 1 }, (_, k) => ({
      name: `v-${String(k).padStart(3, '0')}.mp4`,
      sizeBytes: 1,
      mtimeMs: 1_000 + k,
    }));
    files.push({ name: 'v-000.mp4.json', sizeBytes: 1, mtimeMs: 1_000 });
    expect(draftsToPrune(files, new Set()).sort()).toEqual(['v-000.mp4', 'v-000.mp4.json']);
  });

  it('drops the oldest drafts until the cache fits in 512 MiB', () => {
    const files: DraftFile[] = [
      { name: 'v-b.mp4', sizeBytes: 300 * MIB, mtimeMs: 2 },
      { name: 'v-a.mp4', sizeBytes: 300 * MIB, mtimeMs: 1 },
      { name: 'v-c.mp4', sizeBytes: 300 * MIB, mtimeMs: 3 },
    ];
    expect(draftsToPrune(files, new Set())).toEqual(['v-a.mp4', 'v-b.mp4']);
  });

  it('never drops a kept name', () => {
    const files: DraftFile[] = [
      { name: 'v-a.mp4', sizeBytes: 300 * MIB, mtimeMs: 1 },
      { name: 'v-a.mp4.json', sizeBytes: 1, mtimeMs: 1 },
      { name: 'v-b.mp4', sizeBytes: 300 * MIB, mtimeMs: 2 },
    ];
    expect(draftsToPrune(files, new Set(['v-a.mp4', 'v-a.mp4.json']))).toEqual(['v-b.mp4']);
  });

  it('leaves .part files to staleDrafts', () => {
    const files: DraftFile[] = [{ name: 'v-a.mp4.part', sizeBytes: 900 * MIB, mtimeMs: 1 }];
    expect(draftsToPrune(files, new Set())).toEqual([]);
  });
});

describe('staleDrafts', () => {
  it('returns files older than a day and every .part', () => {
    const now = 10 * DRAFT_MAX_AGE_MS;
    const files: DraftFile[] = [
      { name: 'v-old.mp4', sizeBytes: 1, mtimeMs: now - 25 * 60 * 60 * 1000 },
      { name: 'x.mp4.part', sizeBytes: 1, mtimeMs: now },
      { name: 'v-new.mp4', sizeBytes: 1, mtimeMs: now },
    ];
    expect(staleDrafts(files, now).sort()).toEqual(['v-old.mp4', 'x.mp4.part']);
  });
});
