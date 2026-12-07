import { ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  catalogFamilies,
  libraryFacesFor,
  resolveFont,
  type FontFamilyInfo,
} from '../domain/font-catalog.js';
import type { FontLibraryIndex } from '../domain/font-library-index.js';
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

/** Library families (lower case) whose every face is on disk, bundled or downloaded. */
async function installedFamilies(
  fonts: FontProvider,
  index: FontLibraryIndex,
): Promise<Set<string>> {
  const checks = await Promise.all(
    index.families.map(async (family) => {
      const present = await Promise.all(family.faces.map((face) => fonts.hasLibraryFont(face)));
      return present.every(Boolean) ? [family.family.toLowerCase()] : [];
    }),
  );
  return new Set(checks.flat());
}

/** The families a style can name (installed or not), without reading any library font file. */
export async function fontFamilies(
  fonts: FontProvider,
  styleId: string | undefined,
): Promise<Result<FontFamilyInfo[], EngineError>> {
  const index = await fonts.libraryIndex();
  if (!index.ok) return index;
  const style = styleId === undefined ? [] : styleFaces(await fonts.styleFonts(styleId));
  return ok(catalogFamilies(index.value, style, await installedFamilies(fonts, index.value)));
}

/**
 * The style's faces and every installed library face (families not downloaded yet are listed
 * as not installed and never registered). FONT_INDEX_INVALID or FONT_MISSING when broken.
 */
export async function loadFontFaces(
  fonts: FontProvider,
  styleFiles: ReadonlyMap<string, Uint8Array>,
): Promise<Result<LoadedFaces, EngineError>> {
  const index = await fonts.libraryIndex();
  if (!index.ok) return index;
  const style = styleFaces(styleFiles);
  const families = catalogFamilies(index.value, style, await installedFamilies(fonts, index.value));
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

/**
 * ASSET_NOT_INSTALLED (with the install_assets call) when a family the render asks for by name
 * is a library family that is not downloaded; it is never silently drawn in a fallback font.
 */
export function requireInstalled(
  families: readonly FontFamilyInfo[],
  wanted: readonly string[],
): Result<void, EngineError> {
  for (const family of wanted) {
    const resolved = resolveFont(families, { family, weight: 400 });
    if (!resolved.ok && resolved.error.code === 'ASSET_NOT_INSTALLED') return resolved;
  }
  return ok(undefined);
}
