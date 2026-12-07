import { readFileSync } from 'node:fs';
import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { FontLibraryIndex } from '../domain/font-library-index.js';
import type { FontProvider } from '../ports/font-provider.port.js';
import { loadFontFaces, styleFaces } from './font-faces.js';
import { createFontLookup } from './font-lookup.js';

const SHA = 'a'.repeat(64);
const bytesOf = (file: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/library/${file}`, import.meta.url)));

const INDEX: FontLibraryIndex = {
  version: 1,
  families: [
    {
      family: 'Anton',
      category: 'display',
      scripts: ['latin'],
      license: 'OFL-1.1',
      faces: [{ weight: 400, file: 'anton/Anton-Regular.ttf', sha256: SHA }],
    },
    {
      family: 'Inter',
      category: 'sans',
      scripts: ['latin'],
      license: 'OFL-1.1',
      faces: [
        { weight: 400, file: 'inter/Inter-Regular.ttf', sha256: SHA },
        { weight: 800, file: 'inter/Inter-ExtraBold.ttf', sha256: SHA },
      ],
    },
  ],
};

function provider(overrides: Partial<FontProvider> = {}): FontProvider & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    bundled: () => Promise.resolve(ok([])),
    styleFonts: () => Promise.resolve(new Map()),
    libraryIndex: () => Promise.resolve(ok(INDEX)),
    libraryFont: (file) => {
      reads.push(file);
      return Promise.resolve(ok(bytesOf(file)));
    },
    ...overrides,
  };
}

/** A style shipping its own Inter (here the library's Regular file under another name). */
const STYLE_INTER = new Map([['BrandInter', bytesOf('inter/Inter-Regular.ttf')]]);

describe('loadFontFaces', () => {
  it('reads every library face under its family name', async () => {
    const fonts = provider();
    const loaded = await loadFontFaces(fonts, new Map());
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(loaded.value.faces.map((f) => `${f.family} ${String(f.weight)}`)).toEqual([
      'Anton 400',
      'Inter 400',
      'Inter 800',
    ]);
    expect(fonts.reads).toHaveLength(3);
  });

  it("lets a style's own family replace the library's, without reading the library files", async () => {
    const fonts = provider();
    const loaded = await loadFontFaces(fonts, STYLE_INTER);
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(loaded.value.faces.map((f) => `${f.family} ${String(f.weight)}`)).toEqual([
      'Inter 400',
      'Anton 400',
    ]);
    expect(fonts.reads).toEqual(['anton/Anton-Regular.ttf']);
    expect(loaded.value.families[0]).toEqual({ family: 'Inter', weights: [400], source: 'style' });
  });

  it('returns FONT_MISSING when a library file is gone', async () => {
    const missing = engineError('FONT_MISSING', 'gone');
    const fonts = provider({ libraryFont: () => Promise.resolve(err(missing)) });
    expect(await loadFontFaces(fonts, new Map())).toEqual(err(missing));
  });

  it('returns the index error when the index is broken', async () => {
    const broken = engineError('FONT_INDEX_INVALID', 'bad');
    const fonts = provider({ libraryIndex: () => Promise.resolve(err(broken)) });
    expect(await loadFontFaces(fonts, new Map())).toEqual(err(broken));
  });
});

describe('styleFaces', () => {
  it('skips style files that are not readable fonts', () => {
    const files = new Map([['junk', new Uint8Array([1, 2, 3])], ...STYLE_INTER]);
    expect(styleFaces(files).map((face) => face.family)).toEqual(['Inter']);
  });
});

describe('createFontLookup', () => {
  it('lists families and resolves for a style without reading library files', async () => {
    const fonts = provider({ styleFonts: () => Promise.resolve(STYLE_INTER) });
    const lookup = createFontLookup(fonts);
    const listed = await lookup.families('brand');
    expect(listed.ok && listed.value.map((f) => f.family)).toEqual(['Inter', 'Anton']);
    const resolved = await lookup.resolve({ family: 'inter', weight: 800, styleId: 'brand' });
    expect(resolved.ok && resolved.value).toMatchObject({ weight: 400, source: 'style' });
    const plain = await lookup.resolve({ family: 'inter', weight: 700 });
    expect(plain.ok && plain.value).toMatchObject({ weight: 800, source: 'library' });
    expect(fonts.reads).toEqual([]);
  });
});
