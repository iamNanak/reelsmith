import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { engineError, err, ok, type EngineError } from '@reelsmith/schema';
import type { MusicFiles, OriginalFetcher, OriginalRequest } from '../ports/music-store.port.js';

async function fileSha256(path: string): Promise<string | undefined> {
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  } catch {
    return undefined;
  }
  return hash.digest('hex');
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

async function download(url: string, signal?: AbortSignal): Promise<Uint8Array | string> {
  try {
    const response = await fetch(url, signal === undefined ? {} : { signal });
    if (!response.ok) return `HTTP ${String(response.status)} from ${url}`;
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    return `${url}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * OriginalFetcher over HTTPS (Node's fetch): keeps a file that already matches, else tries
 * each URL in turn, checks the sha256 in memory and writes `<target>.part` → `<target>`.
 * The shared asset store (P2-15) replaces exactly this function.
 */
export const fetchOriginalOverHttp: OriginalFetcher = async (req: OriginalRequest) => {
  if ((await fileSha256(req.target)) === req.sha256) return ok(undefined);
  const failures: string[] = [];
  for (const url of req.urls) {
    const bytes = await download(url, req.signal);
    if (typeof bytes === 'string') {
      failures.push(bytes);
      continue;
    }
    if (sha256(bytes) !== req.sha256) {
      failures.push(`${url}: sha256 does not match`);
      continue;
    }
    await writeFile(`${req.target}.part`, bytes);
    await rename(`${req.target}.part`, req.target);
    return ok(undefined);
  }
  return err(fetchFailed(failures));
};

function fetchFailed(failures: readonly string[]): EngineError {
  const mismatch = failures.length > 0 && failures.every((f) => f.endsWith('does not match'));
  return engineError(
    mismatch ? 'CHECKSUM_MISMATCH' : 'DOWNLOAD_FAILED',
    `Could not get the original: ${failures.join('; ')}.`,
    mismatch
      ? 'The file at the source changed; the catalogue entry needs a new check before it can be used.'
      : 'Check the internet connection and run the fetch again.',
  );
}

/** MusicFiles on node:fs. */
export function createNodeMusicFiles(): MusicFiles {
  return {
    makeDir: async (dir) => {
      await mkdir(dir, { recursive: true });
    },
    rename: (from, to) => rename(from, to),
    remove: (path) => rm(path, { force: true }),
    writeText: (path, text) => writeFile(path, text, 'utf8'),
  };
}
