import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
import type { StyleCatalog } from '../../src/ports/catalog.port.js';

export interface StyleCatalogSubject {
  readonly styles: StyleCatalog;
  /** A style this catalog must list. */
  readonly styleId: string;
}

export function styleCatalogContract(
  name: string,
  setup: () => Promise<StyleCatalogSubject>,
): void {
  describe(`StyleCatalog contract: ${name}`, () => {
    let s: StyleCatalogSubject;
    // The real set-up analyses a clip; on a loaded machine that takes far longer than 10 s.
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);

    it('lists each style with an id, a title and a JSON Schema object for its slots', async () => {
      const styles = await s.styles.listStyles();
      const style = styles.find((entry) => entry.id === s.styleId);
      expect(style).toBeDefined();
      expect(typeof style?.title).toBe('string');
      expect(style?.slots).toMatchObject({ type: 'object' });
    });
  });
}
