import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/**
 * Typed manifests for the optional assets Reelsmith downloads on demand (fonts, models, later
 * music). Each kind owns its manifest; the asset store reads them all the same way. Every file
 * has a pinned upstream URL and a sha256, so nothing unverified ever lands on disk.
 */
export type AssetKind = string;

/** The file sits inside a zip at `url`; the zip itself is checked too, then the entry. */
export interface AssetArchive {
  /** Path of the entry inside the zip, e.g. `extras/ttf/Inter-Bold.ttf`. */
  readonly entry: string;
  readonly sha256: string;
  readonly size: number;
}

export interface AssetFile {
  /** Where it is saved, relative to the kind's folder (forward slashes). */
  readonly path: string;
  /** Pinned upstream URL: the file itself, or the zip it comes in (`archive`). */
  readonly url: string;
  /** Pinned copies of the same bytes (e.g. a Wayback Machine snapshot), tried in order after `url`. */
  readonly mirrors?: readonly string[];
  /** sha256 and byte size of the saved file. */
  readonly sha256: string;
  readonly size: number;
  readonly archive?: AssetArchive;
}

export interface AssetEntry {
  /** `<kind>:<name>`, unique across every kind, e.g. `font:anton`, `model:whisper-base`. */
  readonly id: string;
  readonly kind: AssetKind;
  readonly title: string;
  /** SPDX id, e.g. OFL-1.1, Apache-2.0, MIT, CC0-1.0. */
  readonly licence: string;
  /** Human page of the upstream project. */
  readonly sourcePage: string;
  readonly files: readonly AssetFile[];
  /** Shipped with Reelsmith in the manifest's `bundledDir`; never downloaded. */
  readonly bundled?: boolean;
}

export interface AssetManifest {
  readonly kind: AssetKind;
  /** Folder name under the assets root, e.g. `fonts`. */
  readonly dir: string;
  /** Where bundled entries' files are, when the manifest has any. */
  readonly bundledDir?: string;
  readonly entries: readonly AssetEntry[];
}

const SHA256 = /^[0-9a-f]{64}$/;
const ID = /^[a-z]+:[a-z0-9][a-z0-9._-]*$/;
const SAFE_PATH = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._\- /]+$/;

function fileProblem(file: AssetFile): string | undefined {
  if (!SAFE_PATH.test(file.path)) return `has an unsafe path "${file.path}"`;
  const urls = [file.url, ...(file.mirrors ?? [])];
  if (!urls.every((url) => /^https?:\/\//.test(url))) return `${file.path} has a non-HTTP URL`;
  if (!SHA256.test(file.sha256)) return `${file.path} has a bad sha256`;
  if (!Number.isInteger(file.size) || file.size <= 0) return `${file.path} has a bad size`;
  return archiveOk(file.archive) ? undefined : `${file.path} has a bad archive entry`;
}

function archiveOk(archive: AssetArchive | undefined): boolean {
  if (archive === undefined) return true;
  return SHA256.test(archive.sha256) && archive.size > 0 && archive.entry !== '';
}

function entryProblem(manifest: AssetManifest, entry: AssetEntry): string | undefined {
  if (!ID.test(entry.id) || !entry.id.startsWith(`${manifest.kind}:`)) {
    return `id must look like "${manifest.kind}:<name>"`;
  }
  if (entry.kind !== manifest.kind) return `kind must be "${manifest.kind}"`;
  if (entry.files.length === 0) return 'has no files';
  if (entry.bundled === true && manifest.bundledDir === undefined) {
    return 'is bundled but the manifest has no bundledDir';
  }
  return entry.files.map(fileProblem).find((problem) => problem !== undefined);
}

/** ASSET_MANIFEST_INVALID naming the first bad entry; ids must be unique. */
export function checkManifest(manifest: AssetManifest): Result<AssetManifest, EngineError> {
  const seen = new Set<string>();
  for (const entry of manifest.entries) {
    const problem = seen.has(entry.id) ? 'appears twice' : entryProblem(manifest, entry);
    if (problem !== undefined) {
      return err(
        engineError(
          'ASSET_MANIFEST_INVALID',
          `The ${manifest.kind} asset manifest is invalid: ${entry.id} ${problem}.`,
          'This is a Reelsmith bug; please report it.',
        ),
      );
    }
    seen.add(entry.id);
  }
  return ok(manifest);
}

/** Bytes on disk once installed. */
export function installedBytes(entry: AssetEntry): number {
  return entry.files.reduce((sum, file) => sum + file.size, 0);
}

/** Bytes a download costs: each file once, each zip once however many files it holds. */
export function downloadBytes(entry: AssetEntry): number {
  const archives = new Map<string, number>();
  let plain = 0;
  for (const file of entry.files) {
    if (file.archive === undefined) plain += file.size;
    else archives.set(file.archive.sha256, file.archive.size);
  }
  return plain + [...archives.values()].reduce((sum, size) => sum + size, 0);
}

/** "84 KB", "1.6 MB", "488 MB": decimal units, as download sizes are usually shown. */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1_000_000) return `${String(Math.max(1, Math.round(bytes / 1000)))} KB`;
  const mb = bytes / 1_000_000;
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${String(Math.round(mb))} MB`;
}
