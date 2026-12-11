import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AnalysisSchema, engineError, err, ok } from '@reelsmith/schema';
import { CUT_NOTES_FILE } from '../domain/cut-notes.js';
import type { FileInspector } from '../ports/media.port.js';
import type { AnalysisStore } from '../ports/support.port.js';
import { isFile } from './tool-error.js';

/** File size and sha256 from the local disk. */
export function createNodeFileInspector(): FileInspector {
  return {
    async inspect({ path, signal }) {
      if (!(await isFile(path))) {
        return err(
          engineError('CLIP_NOT_FOUND', `No file at ${path}.`, 'Check the path and try again.'),
        );
      }
      return hashFile(path, signal);
    },
    exists: ({ path }) => isFile(path),
  };
}

function hashFile(path: string, signal: AbortSignal | undefined) {
  return new Promise<Awaited<ReturnType<FileInspector['inspect']>>>((resolve) => {
    const hash = createHash('sha256');
    let sizeBytes = 0;
    const stream = createReadStream(path, signal ? { signal } : {});
    stream.on('data', (chunk: string | Buffer) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      sizeBytes += bytes.length;
      hash.update(bytes);
    });
    stream.on('error', (error: NodeJS.ErrnoException) => {
      resolve(
        err(
          error.name === 'AbortError'
            ? engineError('ABORTED', 'Analysis was cancelled.')
            : engineError('CLIP_NOT_FOUND', `Could not read ${path}: ${error.message}`),
        ),
      );
    });
    stream.on('end', () => {
      resolve(ok({ sizeBytes, sha256: hash.digest('hex') }));
    });
  });
}

/** Analyses as `<dir>/<id>.json`, written atomically (temp file, then rename). */
export function createJsonAnalysisStore(): AnalysisStore {
  return {
    async save({ analysis, dir }) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, `${analysis.id}.json`);
      const temp = `${path}.${String(process.pid)}.tmp`;
      await writeFile(temp, `${JSON.stringify(analysis, null, 2)}\n`);
      await rename(temp, path);
      return ok(path);
    },
    load: ({ id, dir }) => loadAnalysis(id, dir),
    async saveNotes({ notes, dir }) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, CUT_NOTES_FILE);
      const temp = `${path}.${String(process.pid)}.tmp`;
      await writeFile(temp, `${JSON.stringify(notes, null, 2)}\n`);
      await rename(temp, path);
      return ok(undefined);
    },
  };
}

const RERUN = 'Run analyze again.';

async function loadAnalysis(id: string, dir: string): ReturnType<AnalysisStore['load']> {
  const text = await readFile(join(dir, `${id}.json`), 'utf8').catch(() => undefined);
  if (text === undefined) {
    const message = `No analysis "${id}" in ${dir}.`;
    return err(engineError('ANALYSIS_NOT_FOUND', message, 'Run analyze on the clip first.'));
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err(engineError('ANALYSIS_CORRUPT', `Analysis "${id}" is not valid JSON.`, RERUN));
  }
  const parsed = AnalysisSchema.safeParse(json);
  return parsed.success
    ? ok(parsed.data)
    : err(engineError('ANALYSIS_CORRUPT', `Analysis "${id}" does not match the schema.`, RERUN));
}
