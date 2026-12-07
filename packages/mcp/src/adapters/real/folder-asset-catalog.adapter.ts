import { join } from 'node:path';
import type { AssetCatalog, AssetInfo } from '../../ports/catalog.port.js';
import { readJson } from '../fs-atomic.js';

/**
 * AssetCatalog over encode's asset folder (`luts/index.json`, `sfx/index.json`; by default the
 * bundled CC0 `packages/encode/assets`). encode's AssetLibrary resolves ids to files but cannot
 * list them, so this reads the same indexes. An unreadable index lists nothing; encode then
 * reports ASSETS_UNREADABLE with its hint when a plan uses it.
 */
export function createFolderAssetCatalog(dir: string): AssetCatalog {
  return {
    listLuts: () => readIndex(join(dir, 'luts', 'index.json')),
    listSounds: () => readIndex(join(dir, 'sfx', 'index.json')),
  };
}

async function readIndex(path: string): Promise<AssetInfo[]> {
  const raw = await readJson(path);
  const assets = (raw as { assets?: unknown } | undefined)?.assets;
  if (!Array.isArray(assets)) {
    return [];
  }
  return assets.flatMap((entry: unknown) => {
    const { id, title } = (entry ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || id === '') {
      return [];
    }
    return [{ id, title: typeof title === 'string' ? title : id }];
  });
}
