import type { AssetStatus } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/** Bytes still to download for these assets. */
export function totalDownload(assets: readonly AssetStatus[]): number {
  return assets.reduce((sum, asset) => sum + asset.downloadBytes, 0);
}

export interface InstallSelection {
  readonly ids?: readonly string[] | undefined;
  readonly kind?: string | undefined;
  readonly all?: boolean | undefined;
}

/**
 * install_assets' arguments as asset ids: `ids`, or every asset of `kind` (or of every kind)
 * with `all: true`. A kind alone is refused, so a model kind (hundreds of MB) is never fetched
 * by accident.
 */
export function selectAssets(
  selection: InstallSelection,
  statuses: readonly AssetStatus[],
): Result<string[], EngineError> {
  if (selection.ids !== undefined && selection.ids.length > 0) return ok([...selection.ids]);
  if (selection.all !== true) {
    return err(
      engineError(
        'ASSET_SELECTION',
        'Say which assets to install: ids, or a kind with all: true.',
        'Call list_assets for the ids and sizes, e.g. install_assets {"ids":["font:mukta"]}.',
      ),
    );
  }
  const kind = selection.kind;
  return ok(statuses.filter((a) => kind === undefined || a.kind === kind).map((a) => a.id));
}
