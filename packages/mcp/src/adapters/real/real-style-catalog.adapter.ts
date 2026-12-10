import type { BrollTransitionInfo, StyleCatalog, StyleInfo } from '../../ports/catalog.port.js';

/** A style as render lists it: `problem` is set when it cannot render. */
type ListedStyle = StyleInfo & { readonly problem?: unknown };

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface StyleLister {
  listStyles(): Promise<ListedStyle[]>;
}

/**
 * render's built-in B-roll look (BROLL_STYLE_DEFAULTS in render's broll-style-types.ts), used
 * by a style without broll.json. render lists no transitions for such a style; agents still
 * need the name they can pick. Keep in step with render's defaults.
 */
const BUILT_IN_TRANSITIONS: readonly BrollTransitionInfo[] = [
  { id: 'fade', label: 'Fade', sound: 'none' },
];

function withBrollLook(style: ListedStyle): StyleInfo {
  if (style.brollTransitions.length > 0 || style.problem !== undefined) return style;
  return { ...style, brollTransitions: BUILT_IN_TRANSITIONS, brollBuiltIn: true };
}

/** Styles from render's style folder (REELSMITH_STYLES_DIR, else the repo's `styles/`). */
export function createRealStyleCatalog(engine: StyleLister): StyleCatalog {
  return { listStyles: async () => (await engine.listStyles()).map(withBrollLook) };
}
