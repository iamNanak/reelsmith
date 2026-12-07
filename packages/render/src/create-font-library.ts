import { join } from 'node:path';
import type { AssetManifest } from '@reelsmith/platform';
import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { createFsFontProvider, DEFAULT_FONTS_DIR } from './adapters/fs-font-provider.adapter.js';
import { createFontLookup, type FontLibrary } from './application/font-lookup.js';
import { fontAssetManifest } from './domain/font-assets.js';

export interface FontLibraryDeps {
  /** Folder of style folders; a style's `fonts/` files win over the library for that style. */
  readonly stylesDir: string;
  /** Bundled fonts; defaults to this package's assets/fonts. */
  readonly fontsDir?: string;
  /** Families downloaded on demand (the asset store's `fonts` folder); none when left out. */
  readonly installedFontsDir?: string;
}

/**
 * The font library read from disk: list families (installed or available to download) and
 * resolve (family, weight). A family that is not installed resolves to ASSET_NOT_INSTALLED.
 */
export function createFontLibrary(deps: FontLibraryDeps): FontLibrary {
  return createFontLookup(createFsFontProvider(deps));
}

/**
 * The font library as the asset store's `font` kind: every family with its pinned files;
 * bundled families point into `<fontsDir>/library`. FONT_INDEX_INVALID when the index is bad.
 */
export async function loadFontAssetManifest(
  fontsDir: string = DEFAULT_FONTS_DIR,
): Promise<Result<AssetManifest, EngineError>> {
  const index = await createFsFontProvider({ stylesDir: '', fontsDir }).libraryIndex();
  return index.ok ? ok(fontAssetManifest(index.value, join(fontsDir, 'library'))) : index;
}
