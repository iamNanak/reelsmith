import { readFile, stat, writeFile } from 'node:fs/promises';
import { sha256File } from './download-file.adapter.js';

/**
 * Whether a file on disk is the one a manifest pins: right size every time, right sha256 once.
 * The hash result is cached in `<file>.verified.json` (the same sidecar analyze's model store
 * writes) and redone when the size or modification time change.
 */
interface Sidecar {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

export interface Pinned {
  readonly sha256: string;
  readonly size: number;
}

async function sidecarMatches(path: string, expected: Sidecar): Promise<boolean> {
  const text = await readFile(`${path}.verified.json`, 'utf8').catch(() => undefined);
  if (text === undefined) return false;
  try {
    const saved = JSON.parse(text) as Partial<Sidecar>;
    return (
      saved.sizeBytes === expected.sizeBytes &&
      saved.mtimeMs === expected.mtimeMs &&
      saved.sha256 === expected.sha256
    );
  } catch {
    return false;
  }
}

/** Records that `path` was checked against `sha256` as it is now. */
export async function markVerified(path: string, sha256: string): Promise<void> {
  const info = await stat(path);
  const sidecar: Sidecar = { sizeBytes: info.size, mtimeMs: info.mtimeMs, sha256 };
  await writeFile(`${path}.verified.json`, JSON.stringify(sidecar)).catch(() => undefined);
}

export async function isVerified(path: string, pinned: Pinned): Promise<boolean> {
  const info = await stat(path).catch(() => undefined);
  if (info?.isFile() !== true || info.size !== pinned.size) return false;
  const expected: Sidecar = { sizeBytes: info.size, mtimeMs: info.mtimeMs, sha256: pinned.sha256 };
  if (await sidecarMatches(path, expected)) return true;
  if ((await sha256File(path)) !== pinned.sha256) return false;
  await markVerified(path, pinned.sha256);
  return true;
}
