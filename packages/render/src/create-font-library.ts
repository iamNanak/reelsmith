import { createFsFontProvider } from './adapters/fs-font-provider.adapter.js';
import { createFontLookup, type FontLibrary } from './application/font-lookup.js';

export interface FontLibraryDeps {
  /** Folder of style folders; a style's `fonts/` files win over the library for that style. */
  readonly stylesDir: string;
  /** Bundled fonts; defaults to this package's assets/fonts. */
  readonly fontsDir?: string;
}

/** The bundled font library read from disk: list families and resolve (family, weight). */
export function createFontLibrary(deps: FontLibraryDeps): FontLibrary {
  return createFontLookup(createFsFontProvider(deps));
}
