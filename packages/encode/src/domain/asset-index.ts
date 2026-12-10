import { closestKey, err, ok, type Result } from '@reelsmith/schema';

/** Bundled asset kinds; each lives in its own folder with an `index.json`. */
export type AssetKind = 'lut' | 'sfx';

export const ASSET_FOLDERS: Readonly<Record<AssetKind, string>> = { lut: 'luts', sfx: 'sfx' };

export type AssetErrorCode =
  'LUT_UNKNOWN' | 'LUT_MISSING' | 'SFX_UNKNOWN' | 'SFX_MISSING' | 'ASSETS_UNREADABLE';

/** An EngineError whose code says which asset problem it is. */
export interface AssetError {
  readonly code: AssetErrorCode;
  readonly message: string;
  readonly hint?: string;
}

export interface AssetEntry {
  readonly id: string;
  /** A plain file name inside the kind's folder (never a path). */
  readonly file: string;
  /** Sounds: what the sound does (whoosh, impact, pop…); sets its level under the voice. */
  readonly category?: string;
  /** Sounds: peak of one channel once the reel mix has upmixed it to stereo, dBFS. */
  readonly mixPeakDb?: number;
  /** Sounds: K-weighted loudness of the sound's active part, LUFS. */
  readonly activeLufs?: number;
}

export type AssetIndex = ReadonlyMap<string, AssetEntry>;

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const KINDS = {
  lut: { unknown: 'LUT_UNKNOWN', missing: 'LUT_MISSING', noun: 'colour look (LUT)' },
  sfx: { unknown: 'SFX_UNKNOWN', missing: 'SFX_MISSING', noun: 'sound effect' },
} as const;

const REINSTALL =
  'Reinstall Reelsmith, or rebuild the assets (scripts/generate-assets.ts, pnpm sfx:import).';

export function assetsUnreadable(kind: AssetKind, detail: string): AssetError {
  return {
    code: 'ASSETS_UNREADABLE',
    message: `The ${KINDS[kind].noun} index (${ASSET_FOLDERS[kind]}/index.json) is unreadable: ${detail}.`,
    hint: REINSTALL,
  };
}

/** `{ [key]: value }` when value is a finite number, else nothing. */
const finite = (key: string, value: unknown): Record<string, number> =>
  typeof value === 'number' && Number.isFinite(value) ? { [key]: value } : {};

function entryOf(value: unknown): AssetEntry | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, file, category, mixPeakDb, activeLufs } = value as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof file !== 'string') return undefined;
  if (!FILE_NAME.test(file)) return undefined;
  return {
    id,
    file,
    ...(typeof category === 'string' ? { category } : {}),
    ...finite('mixPeakDb', mixPeakDb),
    ...finite('activeLufs', activeLufs),
  };
}

/** Reads an `index.json` (`{ version: 1, assets: [{ id, file, … }] }`). */
export function parseAssetIndex(kind: AssetKind, text: string): Result<AssetIndex, AssetError> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err(assetsUnreadable(kind, 'not valid JSON'));
  }
  const assets = (json as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(assets)) return err(assetsUnreadable(kind, 'no "assets" list'));
  const index = new Map<string, AssetEntry>();
  for (const value of assets) {
    const entry = entryOf(value);
    if (entry === undefined) return err(assetsUnreadable(kind, 'an entry has no id or file'));
    index.set(entry.id, entry);
  }
  return ok(index);
}

/** The entry for `id`, or LUT_UNKNOWN / SFX_UNKNOWN with the known ids and a did-you-mean. */
export function findAsset(
  index: AssetIndex,
  lookup: { readonly kind: AssetKind; readonly id: string },
): Result<AssetEntry, AssetError> {
  const entry = index.get(lookup.id);
  if (entry !== undefined) return ok(entry);
  const { unknown, noun } = KINDS[lookup.kind];
  const near = closestKey(lookup.id, index.keys());
  const guess = near === undefined ? '' : ` Did you mean "${near}"?`;
  return err({
    code: unknown,
    message: `There is no ${noun} "${lookup.id}".${guess}`,
    hint: `Known ids: ${[...index.keys()].join(', ')}.`,
  });
}

/** The index lists the asset but its file is gone. */
export function assetMissing(lookup: {
  readonly kind: AssetKind;
  readonly id: string;
}): AssetError {
  const { missing, noun } = KINDS[lookup.kind];
  return {
    code: missing,
    message: `The ${noun} "${lookup.id}" is listed but its file is missing.`,
    hint: REINSTALL,
  };
}
