import { formatBytes, installCall } from '@reelsmith/platform';
import { closestKey, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { fontAssetId, fontDownloadBytes } from './font-assets.js';
import type {
  FontCategory,
  FontLibraryIndex,
  FontScript,
  LibraryFamily,
} from './font-library-index.js';

/**
 * Which font families a render can name, and the weight each request really gets. A style's
 * own `fonts/` folder wins over the bundled library for a family both have.
 */
export type FontSource = 'style' | 'library';

export interface FontFamilyInfo {
  readonly family: string;
  /** Bundled weights, lightest first. */
  readonly weights: readonly number[];
  readonly source: FontSource;
  /** False for a library family that is not downloaded yet (resolve then says how to get it). */
  readonly installed: boolean;
  /** Library families only. */
  readonly category?: FontCategory;
  readonly scripts?: readonly FontScript[];
  /** Library families only: the asset id `install_assets` takes, e.g. `font:anton`. */
  readonly assetId?: string;
  /** Library families that are not installed: what the download costs. */
  readonly downloadBytes?: number;
}

/** A face read from a font file: its family name and OS/2 weight. */
export interface FaceName {
  readonly family: string;
  readonly weight: number;
}

export interface FontRequest {
  readonly family: string;
  readonly weight: number;
}

export interface ResolvedFont {
  /** The family's bundled spelling (lookups ignore case). */
  readonly family: string;
  /** The nearest bundled weight; the request when it is bundled. */
  readonly weight: number;
  readonly requestedWeight: number;
  readonly source: FontSource;
}

/** The bundled weight closest to `wanted`; a tie goes to the heavier one. */
export function nearestWeight(weights: readonly number[], wanted: number): number {
  let best = weights[0] ?? wanted;
  for (const weight of weights) {
    const closer = Math.abs(weight - wanted) < Math.abs(best - wanted);
    const tieHeavier = Math.abs(weight - wanted) === Math.abs(best - wanted) && weight > best;
    if (closer || tieHeavier) best = weight;
  }
  return best;
}

const key = (family: string) => family.toLowerCase();

function styleFamilies(faces: readonly FaceName[]): FontFamilyInfo[] {
  const weights = new Map<string, { family: string; weights: Set<number> }>();
  for (const face of faces) {
    const entry = weights.get(key(face.family)) ?? { family: face.family, weights: new Set() };
    entry.weights.add(face.weight);
    weights.set(key(face.family), entry);
  }
  return [...weights.values()].map((entry) => ({
    family: entry.family,
    weights: [...entry.weights].sort((a, b) => a - b),
    source: 'style',
    installed: true,
  }));
}

function libraryFamily(family: LibraryFamily, installed: boolean): FontFamilyInfo {
  return {
    family: family.family,
    weights: family.faces.map((face) => face.weight).sort((a, b) => a - b),
    source: 'library',
    installed,
    category: family.category,
    scripts: family.scripts,
    assetId: fontAssetId(family),
    ...(installed ? {} : { downloadBytes: fontDownloadBytes(family) }),
  };
}

/**
 * Style families first, then every library family the style does not replace. `installed`
 * holds the library families (any case) whose files are on disk, bundled or downloaded.
 */
export function catalogFamilies(
  index: FontLibraryIndex,
  styleFaces: readonly FaceName[],
  installed: ReadonlySet<string>,
): FontFamilyInfo[] {
  const style = styleFamilies(styleFaces);
  const taken = new Set(style.map((family) => key(family.family)));
  const library = index.families
    .filter((family) => !taken.has(key(family.family)))
    .map((family) => libraryFamily(family, installed.has(key(family.family))));
  return [...style, ...library];
}

/** The installed library faces still in use once the style's families are taken out. */
export function libraryFacesFor(
  index: FontLibraryIndex,
  families: readonly FontFamilyInfo[],
): (FaceName & { readonly file: string })[] {
  const library = families.filter((f) => f.source === 'library' && f.installed);
  const used = new Set(library.map((f) => key(f.family)));
  return index.families
    .filter((family) => used.has(key(family.family)))
    .flatMap((family) =>
      family.faces.map((face) => ({ family: family.family, weight: face.weight, file: face.file })),
    );
}

function unknownFamily(family: string, families: readonly FontFamilyInfo[]): EngineError {
  const names = families.map((info) => info.family);
  const guess = closestKey(key(family), names.map(key));
  const match = names.find((name) => key(name) === guess);
  return {
    code: 'FONT_UNKNOWN',
    message: `There is no font family "${family}".`,
    hint:
      match === undefined
        ? `Available families: ${names.join(', ')}.`
        : `Did you mean \`${match}\`?`,
  };
}

/** A library family that is not downloaded: never a silent fallback, but the call to fix it. */
function notInstalled(info: FontFamilyInfo): EngineError {
  const id = info.assetId ?? '';
  const size = formatBytes(info.downloadBytes ?? 0);
  return {
    code: 'ASSET_NOT_INSTALLED',
    message: `The font family "${info.family}" (${id}) is not installed yet; ${size} to download.`,
    hint: `Tell the user the size, then call ${installCall([id])} and try again.`,
  };
}

/**
 * The family (ignoring case) at its nearest bundled weight; FONT_UNKNOWN with a did-you-mean,
 * or ASSET_NOT_INSTALLED with the install_assets call for a library family not downloaded yet.
 */
export function resolveFont(
  families: readonly FontFamilyInfo[],
  request: FontRequest,
): Result<ResolvedFont, EngineError> {
  const info = families.find((candidate) => key(candidate.family) === key(request.family));
  if (info === undefined) return err(unknownFamily(request.family, families));
  if (!info.installed) return err(notInstalled(info));
  return ok({
    family: info.family,
    weight: nearestWeight(info.weights, request.weight),
    requestedWeight: request.weight,
    source: info.source,
  });
}
