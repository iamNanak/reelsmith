import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { ASSET_ABORTED, checksumFailed, downloadFailed } from '../domain/asset-errors.js';
import type { AssetEntry, AssetFile } from '../domain/asset-manifest.js';
import { downloadVerified, type DownloadProblem } from './download-file.adapter.js';
import type { HttpClient } from './http-get.adapter.js';
import { isVerified, markVerified } from './verified-file.adapter.js';
import { readZipEntry } from './zip-entry.adapter.js';

/** Downloads every missing file of one entry into the kind's folder, verified. */
export interface InstallContext {
  readonly http: HttpClient;
  /** The kind's folder; files land at `<dir>/<file.path>`. */
  readonly dir: string;
  readonly signal?: AbortSignal | undefined;
  readonly onBytes: (bytes: number) => void;
}

function problemError(entry: AssetEntry, path: string, problem: DownloadProblem): EngineError {
  if (problem.kind === 'aborted') return ASSET_ABORTED;
  if (problem.kind === 'checksum') return checksumFailed(entry, path);
  return downloadFailed(entry, problem.reason);
}

/** The file from its URL, else from each mirror in turn; a cancel stops at once. */
async function plainFile(entry: AssetEntry, file: AssetFile, ctx: InstallContext) {
  const path = join(ctx.dir, file.path);
  const reasons: string[] = [];
  let last: DownloadProblem | undefined;
  for (const url of [file.url, ...(file.mirrors ?? [])]) {
    const done = await downloadVerified({ url, path, sha256: file.sha256, size: file.size }, ctx);
    if (done.ok) {
      await markVerified(path, file.sha256);
      return ok(undefined);
    }
    if (done.error.kind === 'aborted') return err(ASSET_ABORTED);
    last = done.error;
    reasons.push(`${url}: ${done.error.reason}`);
  }
  const problem = last ?? { kind: 'network' as const, reason: 'no URL' };
  return err(problemError(entry, file.path, { ...problem, reason: reasons.join('; ') }));
}

function archivePath(ctx: InstallContext, file: AssetFile): string {
  return join(ctx.dir, '.downloads', `${file.archive?.sha256 ?? 'archive'}.zip`);
}

/** The zip, downloaded (resumable) and checked, then the entry pulled out and checked. */
async function archivedFile(
  entry: AssetEntry,
  file: AssetFile & { archive: NonNullable<AssetFile['archive']> },
  ctx: InstallContext,
): Promise<Result<void, EngineError>> {
  const zipPath = archivePath(ctx, file);
  const { sha256, size } = file.archive;
  if (!(await isVerified(zipPath, file.archive))) {
    const zip = await downloadVerified({ url: file.url, path: zipPath, sha256, size }, ctx);
    if (!zip.ok) return err(problemError(entry, file.url, zip.error));
  }
  const bytes = readZipEntry(await readFile(zipPath), file.archive.entry, file.size);
  const sha = bytes.ok ? createHash('sha256').update(bytes.value).digest('hex') : '';
  if (!bytes.ok || sha !== file.sha256 || bytes.value.length !== file.size) {
    return err(checksumFailed(entry, `${file.archive.entry} in ${file.url}`));
  }
  const path = join(ctx.dir, file.path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.part`, bytes.value);
  await rename(`${path}.part`, path);
  await markVerified(path, file.sha256);
  return ok(undefined);
}

async function installFile(entry: AssetEntry, file: AssetFile, ctx: InstallContext) {
  const archive = file.archive;
  return archive === undefined
    ? plainFile(entry, file, ctx)
    : archivedFile(entry, { ...file, archive }, ctx);
}

/** Files of the entry that are not on disk yet (or are damaged). */
export async function missingFiles(entry: AssetEntry, dir: string): Promise<AssetFile[]> {
  const checks = await Promise.all(
    entry.files.map((file) => isVerified(join(dir, file.path), file)),
  );
  return entry.files.filter((_, i) => checks[i] !== true);
}

export async function installEntry(
  entry: AssetEntry,
  ctx: InstallContext,
): Promise<Result<void, EngineError>> {
  const files = await missingFiles(entry, ctx.dir);
  try {
    for (const file of files) {
      const done = await installFile(entry, file, ctx);
      if (!done.ok) return done;
    }
    return ok(undefined);
  } finally {
    const zips = new Set(files.flatMap((file) => (file.archive ? [archivePath(ctx, file)] : [])));
    const leftovers = [...zips].flatMap((zip) => [zip, `${zip}.verified.json`]);
    await Promise.all(leftovers.map((path) => rm(path, { force: true })));
  }
}
