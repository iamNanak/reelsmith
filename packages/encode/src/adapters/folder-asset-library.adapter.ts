import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { err, ok, type Result } from '@reelsmith/schema';
import {
  ASSET_FOLDERS,
  assetMissing,
  assetsUnreadable,
  findAsset,
  parseAssetIndex,
  type AssetError,
  type AssetIndex,
  type AssetKind,
} from '../domain/asset-index.js';
import type { AssetLibrary, SoundAsset } from '../ports/asset-library.port.js';

/** `packages/encode/assets`: the same two levels up from `src/adapters` and `dist/adapters`. */
export const BUNDLED_ASSETS_DIR = fileURLToPath(new URL('../../assets', import.meta.url));

function readIndex(dir: string, kind: AssetKind): Result<AssetIndex, AssetError> {
  let text: string;
  try {
    text = readFileSync(join(dir, ASSET_FOLDERS[kind], 'index.json'), 'utf8');
  } catch {
    return err(assetsUnreadable(kind, 'the file cannot be read'));
  }
  return parseAssetIndex(kind, text);
}

/**
 * AssetLibrary over a folder laid out as `luts/index.json` + `.cube` files and
 * `sfx/index.json` + sound files. Each index is read once, on first use.
 */
export function createFolderAssetLibrary(dir: string = BUNDLED_ASSETS_DIR): AssetLibrary {
  const indexes = new Map<AssetKind, Result<AssetIndex, AssetError>>();
  const resolve = (kind: AssetKind, id: string): Result<SoundAsset, AssetError> => {
    const index = indexes.get(kind) ?? readIndex(dir, kind);
    indexes.set(kind, index);
    if (!index.ok) return index;
    const entry = findAsset(index.value, { kind, id });
    if (!entry.ok) return entry;
    const { file, category, mixPeakDb, activeLufs } = entry.value;
    const path = join(dir, ASSET_FOLDERS[kind], file);
    const facts = {
      ...(category === undefined ? {} : { category }),
      ...(mixPeakDb === undefined ? {} : { mixPeakDb }),
      ...(activeLufs === undefined ? {} : { activeLufs }),
    };
    return existsSync(path) ? ok({ path, ...facts }) : err(assetMissing({ kind, id }));
  };
  return {
    lutPath: (lutId) => {
      const found = resolve('lut', lutId);
      return found.ok ? ok(found.value.path) : found;
    },
    sound: (trackId) => resolve('sfx', trackId),
  };
}
