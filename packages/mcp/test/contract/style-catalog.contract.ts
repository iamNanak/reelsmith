import { beforeAll, describe, expect, it } from 'vitest';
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
    beforeAll(async () => {
      s = await setup();
    });

    it('lists each style with an id, a title and a JSON Schema object for its slots', async () => {
      const styles = await s.styles.listStyles();
      const style = styles.find((entry) => entry.id === s.styleId);
      expect(style).toBeDefined();
      expect(typeof style?.title).toBe('string');
      expect(style?.slots).toMatchObject({ type: 'object' });
    });
  });
}
