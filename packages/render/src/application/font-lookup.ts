import type { EngineError, Result } from '@reelsmith/schema';
import {
  resolveFont,
  type FontFamilyInfo,
  type FontRequest,
  type ResolvedFont,
} from '../domain/font-catalog.js';
import type { FontProvider } from '../ports/font-provider.port.js';
import { fontFamilies } from './font-faces.js';

/**
 * What other code (mcp, viz, caption looks) asks of the fonts: which families exist and which
 * bundled weight a request gets. With a style id, that style's own `fonts/` families come
 * first and replace library families of the same name.
 */
export interface FontLibrary {
  /** Every family with its bundled weights; FONT_INDEX_INVALID when the library is broken. */
  families(styleId?: string): Promise<Result<FontFamilyInfo[], EngineError>>;
  /** The family at its nearest bundled weight; FONT_UNKNOWN with a did-you-mean. */
  resolve(
    request: FontRequest & { readonly styleId?: string },
  ): Promise<Result<ResolvedFont, EngineError>>;
}

export function createFontLookup(fonts: FontProvider): FontLibrary {
  return {
    families: (styleId) => fontFamilies(fonts, styleId),
    async resolve(request) {
      const families = await fontFamilies(fonts, request.styleId);
      return families.ok ? resolveFont(families.value, request) : families;
    },
  };
}
