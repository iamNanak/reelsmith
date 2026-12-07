import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  downloadCommand,
  formatMegabytes,
  MODEL_CATALOG,
  type ModelEntry,
} from '../domain/model-catalog.js';
import type { ModelStore } from '../ports/model-store.port.js';

export interface FsModelStoreOptions {
  /** Searched in order; the first is where the download hint points. */
  readonly dirs: readonly string[];
  readonly catalog?: readonly ModelEntry[];
}

interface Sidecar {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

/**
 * Models on the local disk, verified by size every time and by sha256 once: the result is
 * kept in `<file>.verified.json` next to the model and redone when size or mtime change.
 */
export function createFsModelStore({
  dirs,
  catalog = MODEL_CATALOG,
}: FsModelStoreOptions): ModelStore {
  return {
    async locate(id) {
      const entry = catalog.find((candidate) => candidate.id === id);
      const target = dirs[0] ?? '.';
      if (entry === undefined) {
        return err(engineError('MODEL_MISSING', `Unknown model "${id}".`));
      }
      let firstProblem: EngineError | undefined;
      for (const dir of dirs) {
        const checked = await check(entry, join(dir, entry.file));
        if (checked.ok) {
          return checked;
        }
        firstProblem ??= checked.error.message === '' ? undefined : checked.error;
      }
      return err(missing(entry, target, firstProblem?.message));
    },
  };
}

function missing(entry: ModelEntry, dir: string, problem: string | undefined): EngineError {
  const why = problem ?? `The ${entry.id} model is not downloaded.`;
  return engineError(
    'MODEL_MISSING',
    `${why} It is ${formatMegabytes(entry.sizeBytes)} (${entry.license}).`,
    `Download it with: ${downloadCommand(entry, dir, process.platform === 'win32' ? 'win32' : 'posix')}`,
  );
}

/** ok(path) when good; an error with an empty message when the file is simply absent. */
async function check(entry: ModelEntry, path: string): Promise<Result<string, EngineError>> {
  const info = await stat(path).catch(() => undefined);
  if (info === undefined) {
    return err(engineError('MODEL_MISSING', ''));
  }
  if (info.size !== entry.sizeBytes) {
    return err(
      engineError('MODEL_MISSING', `${path} has the wrong size (${String(info.size)} bytes).`),
    );
  }
  const sidecarPath = `${path}.verified.json`;
  const expected: Sidecar = { sizeBytes: info.size, mtimeMs: info.mtimeMs, sha256: entry.sha256 };
  if (await sidecarMatches(sidecarPath, expected)) {
    return ok(path);
  }
  if ((await sha256Of(path)) !== entry.sha256) {
    return err(engineError('MODEL_MISSING', `${path} failed its checksum (damaged download).`));
  }
  await writeFile(sidecarPath, JSON.stringify(expected)).catch(() => undefined);
  return ok(path);
}

async function sidecarMatches(path: string, expected: Sidecar): Promise<boolean> {
  const text = await readFile(path, 'utf8').catch(() => undefined);
  if (text === undefined) {
    return false;
  }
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

function sha256Of(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'));
      });
  });
}
