import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

const STYLES = '/nonexistent';

function fontsDirWithIndex(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'rs-fonts-'));
  mkdirSync(join(dir, 'library'));
  writeFileSync(join(dir, 'library', 'index.json'), contents);
  return dir;
}

describe('createFsFontProvider: library', () => {
  const fonts = createFsFontProvider({ stylesDir: STYLES });

  it('reads and checks the bundled index', async () => {
    const index = await fonts.libraryIndex();
    if (!index.ok) throw new Error(index.error.message);
    expect(index.value.families.map((family) => family.family)).toContain('Inter');
  });

  it('reads a library file by its index path', async () => {
    const bytes = await fonts.libraryFont('inter/Inter-ExtraBold.ttf');
    expect(bytes.ok && bytes.value.byteLength).toBeGreaterThan(100_000);
  });

  it('returns FONT_MISSING for a file that is not there', async () => {
    const bytes = await fonts.libraryFont('inter/Inter-Hairline.ttf');
    expect(!bytes.ok && bytes.error.code).toBe('FONT_MISSING');
  });

  it('returns FONT_INDEX_INVALID for an index that is missing, not JSON, or off-schema', async () => {
    const dirs = [
      mkdtempSync(join(tmpdir(), 'rs-fonts-')),
      fontsDirWithIndex('{ not json'),
      fontsDirWithIndex(JSON.stringify({ version: 1, families: [{ family: 'X' }] })),
    ];
    for (const fontsDir of dirs) {
      const index = await createFsFontProvider({ stylesDir: STYLES, fontsDir }).libraryIndex();
      expect(!index.ok && index.error.code).toBe('FONT_INDEX_INVALID');
    }
  });
});
