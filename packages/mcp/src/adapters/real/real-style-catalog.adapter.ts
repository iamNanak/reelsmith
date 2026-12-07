import type { StyleCatalog, StyleInfo } from '../../ports/catalog.port.js';

/** The slice of @reelsmith/render's `Renderer` this adapter uses. */
export interface StyleLister {
  listStyles(): Promise<StyleInfo[]>;
}

/** Styles from render's style folder (REELSMITH_STYLES_DIR, else the repo's `styles/`). */
export function createRealStyleCatalog(engine: StyleLister): StyleCatalog {
  return { listStyles: () => engine.listStyles() };
}
