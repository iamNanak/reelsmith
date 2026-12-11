/** The draft cache's limits: a draft is cheap to make again, so the cache stays small. */
export const DRAFT_CACHE_MAX_BYTES = 512 * 1024 ** 2;
export const DRAFT_CACHE_MAX_FILES = 300;
export const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface DraftFile {
  readonly name: string;
  readonly sizeBytes: number;
  readonly mtimeMs: number;
}

const META = '.json';
const PART = '.part';

const isDraft = (name: string): boolean => !name.endsWith(META) && !name.endsWith(PART);

/**
 * The drafts to delete, least recently used first, until at most DRAFT_CACHE_MAX_FILES drafts
 * and DRAFT_CACHE_MAX_BYTES remain. A draft's `.json` meta goes with it; names in `keep` and
 * `.part` files (being written) are never chosen.
 */
export function draftsToPrune(files: readonly DraftFile[], keep: ReadonlySet<string>): string[] {
  const names = new Set(files.map((file) => file.name));
  const sizes = new Map(files.map((file) => [file.name, file.sizeBytes]));
  let bytes = files
    .filter((file) => !file.name.endsWith(PART))
    .reduce((sum, file) => sum + file.sizeBytes, 0);
  let count = files.filter((file) => isDraft(file.name)).length;
  const oldest = files
    .filter((file) => isDraft(file.name) && !keep.has(file.name))
    .sort((a, b) => a.mtimeMs - b.mtimeMs);
  const pruned: string[] = [];
  for (const file of oldest) {
    if (count <= DRAFT_CACHE_MAX_FILES && bytes <= DRAFT_CACHE_MAX_BYTES) break;
    const meta = `${file.name}${META}`;
    const gone = names.has(meta) && !keep.has(meta) ? [file.name, meta] : [file.name];
    pruned.push(...gone);
    bytes -= gone.reduce((sum, name) => sum + (sizes.get(name) ?? 0), 0);
    count -= 1;
  }
  return pruned;
}

/** Drafts older than DRAFT_MAX_AGE_MS, and every `.part` left by a stopped server. */
export function staleDrafts(files: readonly DraftFile[], nowMs: number): string[] {
  return files
    .filter((file) => file.name.endsWith(PART) || nowMs - file.mtimeMs > DRAFT_MAX_AGE_MS)
    .map((file) => file.name);
}
