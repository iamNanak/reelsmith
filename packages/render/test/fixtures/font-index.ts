import type { LibraryFamily } from '../../src/domain/font-library-index.js';

/** A font-library family as index.json holds it, with made-up but well-formed sources. */
export const SHA = 'a'.repeat(64);
const BASE = 'https://raw.githubusercontent.com/google/fonts/0123abc/ofl';

export function libraryFamily(
  family: string,
  weights: readonly number[],
  options: { bundled?: boolean; slug?: string } = {},
): LibraryFamily {
  const slug = options.slug ?? family.toLowerCase().replace(/ /g, '-');
  return {
    family,
    category: 'sans',
    scripts: ['latin'],
    license: 'OFL-1.1',
    bundled: options.bundled ?? true,
    sourcePage: `https://github.com/google/fonts/tree/0123abc/ofl/${slug}`,
    licenseFile: {
      file: `${slug}/OFL.txt`,
      url: `${BASE}/${slug}/OFL.txt`,
      sha256: SHA,
      size: 4_000,
    },
    faces: weights.map((weight) => ({
      weight,
      file: `${slug}/F-${String(weight)}.ttf`,
      url: `${BASE}/${slug}/F-${String(weight)}.ttf`,
      sha256: SHA,
      size: 100_000,
    })),
  };
}
