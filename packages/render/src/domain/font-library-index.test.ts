import { describe, expect, it } from 'vitest';
import { libraryFamily, SHA } from '../../test/fixtures/font-index.js';
import { parseFontLibraryIndex } from './font-library-index.js';

const face = (weight: number, file: string, extra: Record<string, unknown> = {}) => ({
  weight,
  file,
  url: `https://example.org/${file}`,
  sha256: SHA,
  size: 1000,
  ...extra,
});

function family(overrides: Record<string, unknown> = {}) {
  return {
    ...libraryFamily('Inter', []),
    faces: [face(400, 'inter/Inter-Regular.ttf'), face(800, 'inter/Inter-ExtraBold.ttf')],
    ...overrides,
  };
}

const index = (...families: unknown[]) => ({ version: 1, families });

function errorOf(json: unknown) {
  const parsed = parseFontLibraryIndex(json);
  if (parsed.ok) throw new Error('expected FONT_INDEX_INVALID');
  return parsed.error;
}

describe('parseFontLibraryIndex', () => {
  it('accepts families with one static file per weight', () => {
    const parsed = parseFontLibraryIndex(index(family(), family({ family: 'Mukta' })));
    expect(parsed.ok && parsed.value.families.map((f) => f.family)).toEqual(['Inter', 'Mukta']);
  });

  it('rejects a weight listed twice in one family', () => {
    const faces = [face(700, 'inter/Inter-Bold.ttf'), face(700, 'inter/Inter-Bolder.ttf')];
    expect(errorOf(index(family({ faces }))).message).toMatch(/only once per family/);
  });

  it('rejects the same family twice, ignoring case', () => {
    expect(errorOf(index(family(), family({ family: 'inter' }))).code).toBe('FONT_INDEX_INVALID');
  });

  it.each([
    ['a path that leaves the library', face(400, '../x/Evil.ttf')],
    ['a short checksum', face(400, 'inter/Inter-Regular.ttf', { sha256: 'abc' })],
    ['a weight off the 100–900 scale', face(950, 'inter/Inter.ttf')],
    ['a non-font file', face(400, 'inter/Inter.woff2')],
    ['a plain-HTTP source', face(400, 'inter/Inter.ttf', { url: 'http://example.org/x.ttf' })],
    ['no size', face(400, 'inter/Inter.ttf', { size: undefined })],
    ['a zip entry without its checksum', face(400, 'inter/I.ttf', { archive: { entry: 'a' } })],
  ])('rejects %s', (_name, face) => {
    const error = errorOf(index(family({ faces: [face] })));
    expect(error.code).toBe('FONT_INDEX_INVALID');
    expect(error.message).toMatch(/families\.0\.faces\.0/);
  });

  it('rejects a licence outside OFL and Apache-2.0, and unknown fields', () => {
    expect(errorOf(index(family({ license: 'Freeware' }))).code).toBe('FONT_INDEX_INVALID');
    expect(errorOf(index(family({ url: 'x' }))).code).toBe('FONT_INDEX_INVALID');
    expect(errorOf({ version: 2, families: [] }).code).toBe('FONT_INDEX_INVALID');
  });

  it('accepts a face that comes out of an upstream zip', () => {
    const archive = { entry: 'extras/ttf/Inter-Bold.ttf', sha256: SHA, size: 33_707_794 };
    const zipped = family({ faces: [face(700, 'inter/Inter-Bold.ttf', { archive })] });
    expect(parseFontLibraryIndex(index(zipped)).ok).toBe(true);
  });

  it('needs the licence file, the source page and whether the family is bundled', () => {
    for (const key of ['licenseFile', 'sourcePage', 'bundled']) {
      expect(errorOf(index(family({ [key]: undefined }))).code).toBe('FONT_INDEX_INVALID');
    }
  });

  it('rejects a family with no faces', () => {
    expect(errorOf(index(family({ faces: [] }))).code).toBe('FONT_INDEX_INVALID');
  });
});
