import type { EngineError, Result } from '@reelsmith/schema';
import type { FontLibraryIndex } from '../domain/font-library-index.js';

/** Which script a bundled font covers; captions fall back through them in this order. */
export type FontRole = 'latin' | 'devanagari' | 'emoji';

export interface BundledFont {
  readonly role: FontRole;
  readonly bytes: Uint8Array;
}

/** A font registered under its real family name; CanvasKit picks the weight from the file. */
export interface FontFace {
  readonly family: string;
  readonly weight: number;
  readonly bytes: Uint8Array;
}

/**
 * Where font files come from. Only bundled fonts and a style's own `fonts/` folder are ever
 * used, never system fonts, so Mac and Windows render the same pixels.
 */
export interface FontProvider {
  /** FONT_MISSING when a bundled file cannot be read. */
  bundled(): Promise<Result<readonly BundledFont[], EngineError>>;
  /** `<stylesDir>/<id>/fonts/*.ttf|otf` by file name without extension; empty when none. */
  styleFonts(styleId: string): Promise<ReadonlyMap<string, Uint8Array>>;
  /** The bundled library's `index.json`; FONT_INDEX_INVALID when unreadable or invalid. */
  libraryIndex(): Promise<Result<FontLibraryIndex, EngineError>>;
  /**
   * One library file by its index path, from the bundled library or the asset store's fonts
   * folder; FONT_MISSING when it cannot be read.
   */
  libraryFont(file: string): Promise<Result<Uint8Array, EngineError>>;
  /** Whether a library file is on disk at its pinned size (bundled, or downloaded on demand). */
  hasLibraryFont(face: { readonly file: string; readonly size: number }): Promise<boolean>;
}
