import { describe, expect, it } from 'vitest';
import { parseFontLibraryIndex } from './font-library-index.js';

const SHA = 'a'.repeat(64);

function family(overrides: Record<string, unknown> = {}) {
  return {
    family: 'Inter',
    category: 'sans',
    scripts: ['latin'],
    license: 'OFL-1.1',
    faces: [
      { weight: 400, file: 'inter/Inter-Regular.ttf', sha256: SHA },
      { weight: 800, file: 'inter/Inter-ExtraBold.ttf', sha256: SHA },
    ],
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
    const faces = [
      { weight: 700, file: 'inter/Inter-Bold.ttf', sha256: SHA },
      { weight: 700, file: 'inter/Inter-Bolder.ttf', sha256: SHA },
    ];
    expect(errorOf(index(family({ faces }))).message).toMatch(/only once per family/);
  });

  it('rejects the same family twice, ignoring case', () => {
    expect(errorOf(index(family(), family({ family: 'inter' }))).code).toBe('FONT_INDEX_INVALID');
  });

  it.each([
    ['a path that leaves the library', { weight: 400, file: '../x/Evil.ttf', sha256: SHA }],
    ['a short checksum', { weight: 400, file: 'inter/Inter-Regular.ttf', sha256: 'abc' }],
    ['a weight off the 100–900 scale', { weight: 950, file: 'inter/Inter.ttf', sha256: SHA }],
    ['a non-font file', { weight: 400, file: 'inter/Inter.woff2', sha256: SHA }],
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

  it('rejects a family with no faces', () => {
    expect(errorOf(index(family({ faces: [] }))).code).toBe('FONT_INDEX_INVALID');
  });
});
