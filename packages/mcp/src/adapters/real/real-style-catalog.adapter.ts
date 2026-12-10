import type { BrollTransitionInfo, StyleCatalog, StyleInfo } from '../../ports/catalog.port.js';

/** A style as render lists it: `problem` is set when it cannot render. */
type ListedStyle = StyleInfo & { readonly problem?: unknown };

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface StyleLister {
  listStyles(): Promise<ListedStyle[]>;
}

/**
 * Styles from render's style folder (REELSMITH_STYLES_DIR, else the repo's `styles/`). render
 * lists no B-roll transitions for a style without broll.json; such a style gets `builtIn`
 * (render's `builtInBrollTransitions()`, the look it draws with) so agents still see the names
 * they can pick. A broken style gets none.
 */
export function createRealStyleCatalog(
  engine: StyleLister,
  builtIn: readonly BrollTransitionInfo[],
): StyleCatalog {
  const withBrollLook = (style: ListedStyle): StyleInfo =>
    style.brollTransitions.length > 0 || style.problem !== undefined
      ? style
      : { ...style, brollTransitions: builtIn, brollBuiltIn: true };
  return { listStyles: async () => (await engine.listStyles()).map(withBrollLook) };
}
