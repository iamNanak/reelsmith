import type { EngineError, Result } from '@reelsmith/schema';

/** One picture (or clip) that could go on a line: the user's own file or a CC0 / public-domain one. */
export interface BrollCandidate {
  /** `folder:<path inside the user's B-roll folder>` or `openverse:<uuid>`. */
  readonly id: string;
  readonly source: 'folder' | 'openverse';
  readonly title: string;
  readonly creator?: string;
  /** "your own", "CC0 1.0" or "Public Domain Mark 1.0"; nothing else is ever offered. */
  readonly licence: string;
  readonly licenceUrl?: string;
  /** The page the picture comes from, for the record. */
  readonly sourcePage?: string;
  readonly width?: number;
  readonly height?: number;
  /** The source's own tags, lower case or as given (Openverse). */
  readonly tags?: readonly string[];
  /** On disk already: the user's own files, and pictures fetched before. */
  readonly path?: string;
  /** A video clip (MP4, MOV) from the user's own folder, not a picture. */
  readonly video?: boolean;
}

/** A picture on this computer, ready for a `photo` visual's `image`. */
export interface BrollFile {
  readonly candidate: BrollCandidate;
  /** Absolute path of the picture. */
  readonly path: string;
  /** Provenance next to a downloaded picture (`<id>.json`); none for the user's own files. */
  readonly recordPath?: string;
  /** Bytes downloaded by this call (0 when it was on disk). */
  readonly downloadedBytes: number;
}

interface BrollSearchOptions {
  /** Candidates wanted, best first. */
  readonly limit: number;
  readonly signal?: AbortSignal | undefined;
}

/** A small preview of a candidate for the agent to look at. */
export interface BrollThumbnail {
  readonly data: Uint8Array;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

/**
 * Pictures for B-roll: the user's own folder first, then CC0 / public-domain pictures from the
 * web (Openverse). Error codes: BROLL_SEARCH_FAILED (offline, rate limit, HTTP error),
 * BROLL_UNKNOWN (no such id), BROLL_NOT_FREE (licence is not CC0 or public domain),
 * BROLL_TOO_BIG, BROLL_NOT_A_PICTURE, ABORTED.
 */
export interface BrollLibrary {
  search(
    query: string,
    options: BrollSearchOptions,
  ): Promise<Result<BrollCandidate[], EngineError>>;
  /** The picture on disk: downloaded (with its provenance record) unless it already is. */
  fetch(
    id: string,
    options: { readonly signal?: AbortSignal | undefined },
  ): Promise<Result<BrollFile, EngineError>>;
  /** A small preview, or undefined when the source has none. */
  thumbnail(
    id: string,
    options: { readonly signal?: AbortSignal | undefined },
  ): Promise<BrollThumbnail | undefined>;
}
