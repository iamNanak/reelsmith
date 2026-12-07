// The approved expected/ set travels as a GitHub release `golden-expected-v<n>`: one flat asset
// per file plus expected.lock.json. Only cases whose clip may be re-shared are published; the
// others (e.g. Mixkit clips) are made locally with golden:run --fresh and golden:approve.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { err, ok, type Result } from '@reelsmith/schema';
import { swapIn } from './approve-files.js';
import { hashTree, LOCK_FILE, LockSchema, readLock, writeLock, type Lock } from './lock.js';

export function assetName(path: string): string {
  return path.replaceAll('/', '__');
}

const caseOf = (path: string): string => path.split('/')[0] ?? path;

export interface SyncRequest {
  readonly expectedDir: string;
  /** Bytes of one release asset; rejects when it cannot be downloaded. */
  readonly download: (name: string) => Promise<Buffer>;
  /** True when the case's clip licence allows re-sharing. */
  readonly shareable: (caseId: string) => boolean;
}

async function fetchVerified(req: SyncRequest, lock: Lock, staging: string) {
  const files = Object.entries(lock.files).filter(([path]) => req.shareable(caseOf(path)));
  for (const [path, sha] of files) {
    const bytes = await req.download(assetName(path));
    if (createHash('sha256').update(bytes).digest('hex') !== sha)
      return err(`${path}: sha256 does not match ${LOCK_FILE}; nothing was written`);
    await mkdir(dirname(join(staging, path)), { recursive: true });
    await writeFile(join(staging, path), bytes);
  }
  return ok(files.map(([path]) => path));
}

/** Downloads, verifies every file, then swaps the cases in; returns the number of files. */
export async function syncExpected(req: SyncRequest): Promise<Result<number, string>> {
  const parsed = LockSchema.safeParse(JSON.parse((await req.download(LOCK_FILE)).toString('utf8')));
  if (!parsed.success)
    return err(`the release's ${LOCK_FILE} is not valid: ${parsed.error.message}`);
  await mkdir(req.expectedDir, { recursive: true });
  const staging = await mkdtemp(join(req.expectedDir, '.staging-'));
  try {
    const fetched = await fetchVerified(req, parsed.data, staging);
    if (!fetched.ok) return fetched;
    await swapIn([...new Set(fetched.value.map(caseOf))], {
      staging,
      expectedDir: req.expectedDir,
    });
    const files = await hashTree(req.expectedDir);
    await writeLock(req.expectedDir, { ...parsed.data, files });
    return ok(fetched.value.length);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Prepares the assets the lead uploads by hand: re-shareable cases only, flattened, plus a lock. */
export async function packRelease(req: {
  expectedDir: string;
  outDir: string;
  shareable: (caseId: string) => boolean;
}): Promise<number> {
  const approved = await readLock(req.expectedDir);
  if (approved === undefined)
    throw new Error(`no ${LOCK_FILE} in ${req.expectedDir}; approve first`);
  const all = await hashTree(req.expectedDir);
  const files = Object.fromEntries(
    Object.entries(all).filter(([path]) => req.shareable(caseOf(path))),
  );
  await mkdir(req.outDir, { recursive: true });
  for (const path of Object.keys(files))
    await copyFile(join(req.expectedDir, path), join(req.outDir, assetName(path)));
  await writeLock(req.outDir, { ...approved, files });
  return Object.keys(files).length;
}
