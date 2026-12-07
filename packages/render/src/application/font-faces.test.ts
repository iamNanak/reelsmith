import { readFileSync } from 'node:fs';
import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { libraryFamily, SHA } from '../../test/fixtures/font-index.js';
import type { FontLibraryIndex } from '../domain/font-library-index.js';
import type { FontProvider } from '../ports/font-provider.port.js';
import { loadFontFaces, requireInstalled, styleFaces } from './font-faces.js';
import { createFontLookup } from './font-lookup.js';

const bytesOf = (file: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/library/${file}`, import.meta.url)));

const face = (weight: number, file: string) => ({
  weight,
  file,
  url: `https://x.org/${file}`,
  sha256: SHA,
  size: 1,
});

const INDEX: FontLibraryIndex = {
  version: 1,
  families: [
    { ...libraryFamily('Anton', [400]), faces: [face(400, 'anton/Anton-Regular.ttf')] },
    {
      ...libraryFamily('Inter', [400, 800]),
      faces: [face(400, 'inter/Inter-Regular.ttf'), face(800, 'inter/Inter-ExtraBold.ttf')],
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
    hasLibraryFont: () => Promise.resolve(true),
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
    expect(loaded.value.families[0]).toEqual({
      family: 'Inter',
      weights: [400],
      source: 'style',
      installed: true,
    });
  });

  it('registers only installed library families; the others are listed as not installed', async () => {
    const fonts = provider({
      hasLibraryFont: (f) => Promise.resolve(!f.file.startsWith('anton/')),
    });
    const loaded = await loadFontFaces(fonts, new Map());
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(fonts.reads).toEqual(['inter/Inter-Regular.ttf', 'inter/Inter-ExtraBold.ttf']);
    const anton = loaded.value.families.find((f) => f.family === 'Anton');
    expect(anton).toMatchObject({ installed: false, assetId: 'font:anton' });
    expect(requireInstalled(loaded.value.families, ['Inter', 'Unknown Family']).ok).toBe(true);
    const needed = requireInstalled(loaded.value.families, ['anton']);
    expect(!needed.ok && needed.error.code).toBe('ASSET_NOT_INSTALLED');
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

  it('answers a family that is not downloaded with the install_assets call', async () => {
    const lookup = createFontLookup(provider({ hasLibraryFont: () => Promise.resolve(false) }));
    const listed = await lookup.families();
    expect(listed.ok && listed.value.map((f) => f.installed)).toEqual([false, false]);
    const resolved = await lookup.resolve({ family: 'Anton', weight: 400 });
    expect(!resolved.ok && resolved.error.hint).toContain('install_assets {"ids":["font:anton"]}');
  });
});
