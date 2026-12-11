import type { BrollTransitionInfo, StyleCatalog, StyleInfo } from '../../ports/catalog.port.js';
import type { Logger } from '../../ports/logger.port.js';

/** A style as render lists it: `problem` is set when it cannot render. */
type ListedStyle = StyleInfo & { readonly problem?: { code?: unknown; message?: unknown } };

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface StyleLister {
  listStyles(): Promise<ListedStyle[]>;
}

/**
 * Styles from render's style folder (REELSMITH_STYLES_DIR, else the repo's `styles/`). A style
 * that cannot render (a half-made folder) is skipped, with one warning, so nothing defaults to
 * it; a plan that names it still gets render's reason from the slot checks. render lists no
 * B-roll transitions for a style without broll.json; such a style gets `builtIn` (render's
 * `builtInBrollTransitions()`, the look it draws with) so agents still see the names they can pick.
 */
export function createRealStyleCatalog(
  engine: StyleLister,
  options: { builtIn: readonly BrollTransitionInfo[]; logger?: Logger },
): StyleCatalog {
  const warned = new Set<string>();
  const usable = (style: ListedStyle): boolean => {
    if (style.problem === undefined) return true;
    if (!warned.has(style.id)) {
      warned.add(style.id);
      const { code, message } = style.problem;
      options.logger?.warn('style skipped: it cannot render', { styleId: style.id, code, message });
    }
    return false;
  };
  const withBrollLook = (style: ListedStyle): StyleInfo =>
    style.brollTransitions.length > 0
      ? style
      : { ...style, brollTransitions: options.builtIn, brollBuiltIn: true };
  return {
    listStyles: async () => (await engine.listStyles()).filter(usable).map(withBrollLook),
  };
}
