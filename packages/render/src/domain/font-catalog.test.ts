import { describe, expect, it } from 'vitest';
import {
  catalogFamilies,
  libraryFacesFor,
  nearestWeight,
  resolveFont,
  type FontFamilyInfo,
} from './font-catalog.js';
import type { FontLibraryIndex } from './font-library-index.js';

const SHA = 'a'.repeat(64);

function libraryFamily(family: string, weights: number[]): FontLibraryIndex['families'][number] {
  const slug = family.toLowerCase().replace(/ /g, '-');
  return {
    family,
    category: 'sans',
    scripts: ['latin'],
    license: 'OFL-1.1',
    faces: weights.map((weight) => ({
      weight,
      file: `${slug}/F-${String(weight)}.ttf`,
      sha256: SHA,
    })),
  };
}

const INDEX: FontLibraryIndex = {
  version: 1,
  families: [
    libraryFamily('Inter', [400, 600, 700, 800]),
    libraryFamily('Bebas Neue', [400]),
    libraryFamily('Montserrat', [900, 400, 700]),
  ],
};

const families = catalogFamilies(INDEX, []);

function resolved(request: { family: string; weight: number }, from = families) {
  const result = resolveFont(from, request);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('nearestWeight', () => {
  it.each([
    [[400, 700, 900], 700, 700],
    [[400, 700, 900], 600, 700],
    [[400, 700, 900], 500, 400],
    [[400, 700, 900], 800, 900],
    [[400, 700, 900], 100, 400],
    [[400, 800], 700, 800],
    [[400, 800], 600, 800],
    [[400], 900, 400],
  ])('in %j asks %i, gets %i', (weights, wanted, expected) => {
    expect(nearestWeight(weights, wanted)).toBe(expected);
  });
});

describe('catalogFamilies', () => {
  it('lists library families with sorted weights, category and scripts', () => {
    expect(families.find((f) => f.family === 'Montserrat')).toEqual({
      family: 'Montserrat',
      weights: [400, 700, 900],
      source: 'library',
      category: 'sans',
      scripts: ['latin'],
    });
  });

  it("puts a style's own families first and drops the library family they replace", () => {
    const style = [
      { family: 'inter', weight: 900 },
      { family: 'inter', weight: 400 },
      { family: 'Brand Sans', weight: 700 },
    ];
    const withStyle = catalogFamilies(INDEX, style);
    expect(withStyle.map((f) => `${f.family}:${f.source}`)).toEqual([
      'inter:style',
      'Brand Sans:style',
      'Bebas Neue:library',
      'Montserrat:library',
    ]);
    expect(withStyle[0]?.weights).toEqual([400, 900]);
    expect(libraryFacesFor(INDEX, withStyle).map((f) => f.family)).not.toContain('Inter');
  });

  it('libraryFacesFor lists every face of the families still in use', () => {
    expect(libraryFacesFor(INDEX, families)).toHaveLength(8);
    expect(libraryFacesFor(INDEX, families)[0]).toEqual({
      family: 'Inter',
      weight: 400,
      file: 'inter/F-400.ttf',
    });
  });
});

describe('resolveFont', () => {
  it('returns a bundled weight as asked', () => {
    expect(resolved({ family: 'Inter', weight: 800 })).toEqual({
      family: 'Inter',
      weight: 800,
      requestedWeight: 800,
      source: 'library',
    });
  });

  it('ignores case and moves to the nearest bundled weight', () => {
    expect(resolved({ family: 'bebas neue', weight: 800 })).toMatchObject({
      family: 'Bebas Neue',
      weight: 400,
      requestedWeight: 800,
    });
  });

  it('answers an unknown family with FONT_UNKNOWN and a did-you-mean', () => {
    const result = resolveFont(families, { family: 'Intr', weight: 400 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: 'FONT_UNKNOWN',
      message: 'There is no font family "Intr".',
      hint: 'Did you mean `Inter`?',
    });
  });

  it('lists the families when nothing is close', () => {
    const result = resolveFont(families, { family: 'Comic Sans MS', weight: 400 });
    expect(!result.ok && result.error.hint).toBe(
      'Available families: Inter, Bebas Neue, Montserrat.',
    );
  });

  it('resolves to the style face when a style replaces a library family', () => {
    const style: FontFamilyInfo[] = catalogFamilies(INDEX, [{ family: 'Inter', weight: 900 }]);
    expect(resolved({ family: 'Inter', weight: 400 }, style)).toMatchObject({
      weight: 900,
      source: 'style',
    });
  });
});
