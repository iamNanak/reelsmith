import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frameHashes, snapshotRequests } from './absent-snapshot.js';

/**
 * Absent = today: with no motion family and no data.entrance, every proof visual draws exactly
 * what it drew before families existed. The hashes were taken from the code before the change.
 */
const BEFORE = JSON.parse(
  readFileSync(new URL('./absent-snapshot.json', import.meta.url), 'utf8'),
) as Record<string, Record<string, string>>;

describe('visualFrame with no motion family', () => {
  for (const { key, request } of snapshotRequests()) {
    it(`${key} draws what it drew before`, () => {
      expect(frameHashes(request)).toEqual(BEFORE[key]);
    });
  }
});
