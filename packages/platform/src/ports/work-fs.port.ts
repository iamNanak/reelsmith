import type { EngineError, Result } from '@reelsmith/schema';

/**
 * The file operations the engine needs for its work directory and outputs.
 * Unexpected failures (disk full, permission denied on write) reject; a missing or unreadable
 * file on read is an expected failure and comes back as a Result.
 */
export interface WorkFs {
  /** Writes a temp file in the same directory, flushes it, then renames it over `path`. */
  writeFileAtomic(path: string, data: string | Uint8Array): Promise<void>;
  /** UTF-8 text. Errors: FILE_NOT_FOUND, FILE_NOT_READABLE. */
  readText(path: string): Promise<Result<string, EngineError>>;
  /** Bytes available to this user on the volume that holds `dir`. */
  freeBytes(dir: string): Promise<number>;
  exists(path: string): Promise<boolean>;
  /** Removes a file or a whole directory. A missing path is not an error. */
  remove(path: string): Promise<void>;
  /** Entry names (not paths), sorted. A missing directory lists as []. */
  list(dir: string): Promise<string[]>;
  /** Creates the directory and its parents if needed. */
  ensureDir(dir: string): Promise<void>;
}
