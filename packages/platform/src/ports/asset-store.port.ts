import type { EngineError, Result } from '@reelsmith/schema';
import type { AssetEntry, AssetKind } from '../domain/asset-manifest.js';

/** `bundled`: ships with Reelsmith. `installed`: downloaded and verified. `available`: not yet. */
export type AssetState = 'bundled' | 'installed' | 'available';

export interface AssetStatus {
  readonly id: string;
  readonly kind: AssetKind;
  readonly title: string;
  readonly licence: string;
  readonly sourcePage: string;
  readonly state: AssetState;
  /** Bytes on disk once installed. */
  readonly sizeBytes: number;
  /** Bytes a download costs (0 once installed or bundled). */
  readonly downloadBytes: number;
}

/** Same shape as every long call's progress in 0003. */
export interface AssetProgress {
  readonly stage: string;
  readonly percent: number;
  readonly note?: string;
}

export interface EnsureOptions {
  /** Abort stops the download; the `.part` file stays so the next ensure resumes. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: AssetProgress) => void;
}

/**
 * A step some kinds need after their files are downloaded and checked (music: cut and
 * loudness-normalise the original into the track the mix reads). The store runs it under the
 * asset's lock; an asset counts as installed only once it is finished.
 */
export interface AssetFinisher {
  /** True when the finished product is on disk; then the downloaded files are not needed. */
  isFinished(entry: AssetEntry, dir: string): Promise<boolean>;
  /** Makes the finished product from the downloaded files in `dir`. */
  finish(
    entry: AssetEntry,
    ctx: { readonly dir: string; readonly signal?: AbortSignal | undefined },
  ): Promise<Result<void, EngineError>>;
}

export interface EnsureReport {
  /** Downloaded and verified by this call. */
  readonly installed: readonly string[];
  /** Already there (installed or bundled); nothing was fetched. */
  readonly present: readonly string[];
  readonly downloadedBytes: number;
}

/**
 * Optional assets on the user's own computer, fetched on demand straight from their open-source
 * source and checked by sha256. Nothing is ever uploaded.
 */
export interface AssetStore {
  /** Every asset of every kind (or of one kind), with its state, size and licence. */
  list(kind?: AssetKind): Promise<AssetStatus[]>;
  /**
   * Downloads whatever of `ids` is missing. Errors: ASSET_UNKNOWN (did-you-mean),
   * ASSET_DOWNLOAD_FAILED (offline, HTTP error), ASSET_CHECKSUM (file deleted), ABORTED.
   */
  ensure(
    ids: readonly string[],
    options?: EnsureOptions,
  ): Promise<Result<EnsureReport, EngineError>>;
  /**
   * Absolute path of one of the asset's files (its first when `file` is left out).
   * ASSET_NOT_INSTALLED with the install_assets call, or ASSET_UNKNOWN.
   */
  path(id: string, file?: string): Promise<Result<string, EngineError>>;
  /** The folder a kind's files are saved in (installed files keep their manifest paths). */
  dir(kind: AssetKind): string;
}
