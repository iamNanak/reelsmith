/**
 * Composition root, asset part: one asset store on the user's computer for every optional
 * asset kind. Fonts come from render's library index, models from analyze's catalog; music
 * joins as one more manifest. Files land in the per-OS assets folder (REELSMITH_ASSETS_DIR),
 * models in REELSMITH_MODELS_DIR when it is set, where analyze already looks.
 */
import { join } from 'node:path';
import { MODEL_KIND, modelAssetManifest } from '@reelsmith/analyze';
import {
  createNodeAssetStore,
  defaultAssetsDir,
  defaultModelsDir,
  type AssetManifest,
  type AssetStore,
} from '@reelsmith/platform';
import { FONT_KIND, loadFontAssetManifest } from '@reelsmith/render';
import type { AssetInstaller } from './ports/asset-installer.port.js';

type Env = Readonly<Record<string, string | undefined>>;

export interface AssetDirs {
  readonly root: string;
  /** Downloaded font families, at their library index paths (render's installedFontsDir). */
  readonly fonts: string;
  readonly models: string;
}

export function assetDirsFor(env: Env, homeDir: string): AssetDirs {
  const options = { env, home: homeDir };
  const root = defaultAssetsDir(options);
  return { root, fonts: join(root, 'fonts'), models: defaultModelsDir(options) };
}

async function openStore(dirs: AssetDirs): Promise<AssetStore> {
  const fonts = await loadFontAssetManifest();
  // A broken font index is a packaging bug; render reports it (FONT_INDEX_INVALID) on use.
  const manifests: AssetManifest[] = [modelAssetManifest(), ...(fonts.ok ? [fonts.value] : [])];
  return createNodeAssetStore({
    manifests,
    root: dirs.root,
    dirs: { [FONT_KIND]: dirs.fonts, [MODEL_KIND]: dirs.models },
  });
}

/** The real asset store, opened on first use (reading the font index is async). */
export function createRealAssetInstaller(dirs: AssetDirs): AssetInstaller {
  let store: Promise<AssetStore> | undefined;
  const opened = () => (store ??= openStore(dirs));
  return {
    list: async () => (await opened()).list(),
    ensure: async (ids, options) => (await opened()).ensure(ids, options),
  };
}
