export const HEIC_CACHE_MAX_FILES = 200;
export const HEIC_CACHE_MAX_BYTES = 2 * 1024 ** 3;
/** A finished file used within this long is never pruned (a running job may still need it). */
export const HEIC_CACHE_MIN_AGE_MS = 24 * 60 * 60 * 1000;
/** A `.part` file this old cannot belong to a running conversion. */
const STALE_PART_MS = 60 * 60 * 1000;

export interface CacheFile {
  readonly name: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

const isPart = (name: string): boolean => name.endsWith('.part');

/**
 * Names to delete from the conversion cache, oldest first: stale `.part` files, then the
 * oldest finished files until both the count and the size limit hold. `keep` (the file
 * just made or used), fresh `.part` files and files younger than HEIC_CACHE_MIN_AGE_MS
 * are never returned, so the cache may briefly exceed the limits.
 */
export function filesToPrune(files: readonly CacheFile[], keep: string, nowMs: number): string[] {
  const stale = files.filter((f) => isPart(f.name) && nowMs - f.mtimeMs > STALE_PART_MS);
  const pruned = stale.map((f) => f.name);
  const gone = new Set(pruned);
  let count = files.length - gone.size;
  let bytes = files.reduce((sum, f) => sum + (gone.has(f.name) ? 0 : f.sizeBytes), 0);
  const candidates = files
    .filter(
      (f) =>
        !gone.has(f.name) &&
        !isPart(f.name) &&
        f.name !== keep &&
        nowMs - f.mtimeMs >= HEIC_CACHE_MIN_AGE_MS,
    )
    .sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const f of candidates) {
    if (count <= HEIC_CACHE_MAX_FILES && bytes <= HEIC_CACHE_MAX_BYTES) break;
    pruned.push(f.name);
    count -= 1;
    bytes -= f.sizeBytes;
  }
  return pruned;
}
