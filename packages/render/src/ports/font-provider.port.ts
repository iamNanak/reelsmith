import type { EngineError, Result } from '@reelsmith/schema';

/** Which script a bundled font covers; captions fall back through them in this order. */
export type FontRole = 'latin' | 'devanagari' | 'emoji';

export interface BundledFont {
  readonly role: FontRole;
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
}
