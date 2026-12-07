import {
  downloadBytes,
  type AssetEntry,
  type AssetFile,
  type AssetManifest,
} from '@reelsmith/platform';
import type { FontLibraryIndex, LibraryFamily } from './font-library-index.js';

/**
 * The font library as an asset kind for the shared asset store: one asset per family
 * (`font:<folder>`, e.g. `font:bebas-neue`) with its faces and its licence file. Bundled
 * families point into render's own `assets/fonts/library`; the rest download on demand.
 */
export const FONT_KIND = 'font';

/** The family's folder in the library, which every file of it sits in. */
function folderOf(family: LibraryFamily): string {
  return family.licenseFile.file.split('/')[0] ?? family.family.toLowerCase();
}

export function fontAssetId(family: LibraryFamily): string {
  return `${FONT_KIND}:${folderOf(family)}`;
}

type Downloadable = LibraryFamily['licenseFile'] | LibraryFamily['faces'][number];

function assetFile(source: Downloadable): AssetFile {
  const file = { path: source.file, url: source.url, sha256: source.sha256, size: source.size };
  return source.archive === undefined ? file : { ...file, archive: source.archive };
}

export function fontAsset(family: LibraryFamily): AssetEntry {
  return {
    id: fontAssetId(family),
    kind: FONT_KIND,
    title: family.family,
    licence: family.license,
    sourcePage: family.sourcePage,
    files: [...family.faces.map(assetFile), assetFile(family.licenseFile)],
    ...(family.bundled ? { bundled: true } : {}),
  };
}

/** Every family of the index; `bundledDir` is render's `assets/fonts/library` folder. */
export function fontAssetManifest(index: FontLibraryIndex, bundledDir: string): AssetManifest {
  return { kind: FONT_KIND, dir: 'fonts', bundledDir, entries: index.families.map(fontAsset) };
}

/** Bytes a download of the family costs. */
export function fontDownloadBytes(family: LibraryFamily): number {
  return downloadBytes(fontAsset(family));
}
