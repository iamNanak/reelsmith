import type { AssetStatus, EnsureOptions, EnsureReport } from '@reelsmith/platform';
import type { EngineError, Result } from '@reelsmith/schema';

export type { AssetStatus, EnsureReport };

/**
 * Optional assets (fonts, models, later music) the user's own computer downloads on demand
 * from their open-source source, sha256-checked. Shaped after platform's AssetStore.
 */
export interface AssetInstaller {
  /** Every asset with its state (bundled, installed, available), size and licence. */
  list(): Promise<AssetStatus[]>;
  /** ASSET_UNKNOWN, ASSET_DOWNLOAD_FAILED, ASSET_CHECKSUM or ABORTED. */
  ensure(
    ids: readonly string[],
    options?: EnsureOptions,
  ): Promise<Result<EnsureReport, EngineError>>;
}
