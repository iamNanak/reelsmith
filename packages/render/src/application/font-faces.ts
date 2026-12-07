import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { catalogFamilies, libraryFacesFor, type FontFamilyInfo } from '../domain/font-catalog.js';
import { readSfntFace } from '../domain/sfnt-face.js';
import type { FontFace, FontProvider } from '../ports/font-provider.port.js';

/**
 * The named fonts a render registers: the style's own `fonts/` files under the family names
 * inside them, then every bundled library family the style does not replace.
 */
export interface LoadedFaces {
  readonly families: readonly FontFamilyInfo[];
  readonly faces: readonly FontFace[];
}

/** Style font files that name their family and weight; unreadable ones are left to Lottie. */
export function styleFaces(files: ReadonlyMap<string, Uint8Array>): FontFace[] {
  return [...files.values()].flatMap((bytes) => {
    const face = readSfntFace(bytes);
    return face === undefined ? [] : [{ family: face.family, weight: face.weight, bytes }];
  });
}

/** The families a style can name, without reading any library font file. */
export async function fontFamilies(
  fonts: FontProvider,
  styleId: string | undefined,
): Promise<Result<FontFamilyInfo[], EngineError>> {
  const index = await fonts.libraryIndex();
  if (!index.ok) return index;
  const style = styleId === undefined ? [] : styleFaces(await fonts.styleFonts(styleId));
  return ok(catalogFamilies(index.value, style));
}

/** FONT_INDEX_INVALID or FONT_MISSING when the bundled library is broken. */
export async function loadFontFaces(
  fonts: FontProvider,
  styleFiles: ReadonlyMap<string, Uint8Array>,
): Promise<Result<LoadedFaces, EngineError>> {
  const index = await fonts.libraryIndex();
  if (!index.ok) return index;
  const style = styleFaces(styleFiles);
  const families = catalogFamilies(index.value, style);
  const wanted = libraryFacesFor(index.value, families);
  const bytes = await Promise.all(wanted.map((face) => fonts.libraryFont(face.file)));
  const faces: FontFace[] = [...style];
  for (const [i, face] of wanted.entries()) {
    const read = bytes[i];
    if (read === undefined) continue;
    if (!read.ok) return read;
    faces.push({ family: face.family, weight: face.weight, bytes: read.value });
  }
  return ok({ families, faces });
}
