import type { EngineError, Result } from '@reelsmith/schema';

/** One original file to have on disk, byte for byte. */
export interface OriginalRequest {
  /** Tried in order (the source, then a pinned mirror). */
  readonly urls: readonly string[];
  readonly sha256: string;
  readonly target: string;
  readonly signal?: AbortSignal;
}

/**
 * Makes sure `target` holds the original: kept when its sha256 already matches, else
 * downloaded from the first URL that answers, checked, and only then moved into place.
 * DOWNLOAD_FAILED or CHECKSUM_MISMATCH. The one seam the shared on-demand asset store
 * (P2-15, packages/platform) replaces.
 */
export type OriginalFetcher = (req: OriginalRequest) => Promise<Result<void, EngineError>>;

/** The file operations around a processed track. */
export interface MusicFiles {
  makeDir(dir: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  writeText(path: string, text: string): Promise<void>;
}
