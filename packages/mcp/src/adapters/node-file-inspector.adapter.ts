import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, realpath, stat, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { engineError, err, ok, type EngineError } from '@reelsmith/schema';
import type { FileInspector } from '../ports/work-store.port.js';
import { errorCode } from './fs-atomic.js';

export function createNodeFileInspector(): FileInspector {
  return {
    inspect: async (path) => {
      try {
        const real = await realpath(path);
        const facts = await stat(real);
        if (!facts.isFile()) {
          return err(
            engineError(
              'NOT_A_FILE',
              `${path} is a folder, not a video file.`,
              'Pass the path of the clip itself.',
            ),
          );
        }
        // Opening is the real test: macOS privacy blocks open(), not stat().
        const handle = await open(real, 'r');
        await handle.close();
        return ok({ realPath: real, sizeBytes: facts.size, mtimeMs: Math.trunc(facts.mtimeMs) });
      } catch (error) {
        return err(fileError(path, error));
      }
    },
    sha256: (path) =>
      new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        createReadStream(path)
          .on('data', (chunk) => hash.update(chunk))
          .on('error', reject)
          .on('end', () => {
            resolve(hash.digest('hex'));
          });
      }),
    freeBytes: async (dir) => {
      const facts = await statfs(await existingAncestor(dir));
      return facts.bavail * facts.bsize;
    },
  };
}

function fileError(path: string, error: unknown): EngineError {
  const code = errorCode(error);
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return engineError(
      'CLIP_NOT_FOUND',
      `There is no file at ${path}.`,
      'Check the path; drag the file into the chat to paste its exact path.',
    );
  }
  if (code === 'EPERM' || code === 'EACCES') {
    return engineError(
      'CLIP_NOT_READABLE',
      `macOS did not let Reelsmith read ${path}.`,
      'Open System Settings → Privacy & Security → Files and Folders (or Full Disk Access) and allow the app that runs Reelsmith (Claude, Terminal, Codex…) to read that folder, then try again. Or move the clip to ~/Movies.',
    );
  }
  return engineError('CLIP_NOT_READABLE', `Cannot read ${path}: ${String(error)}`);
}

/** statfs needs a path that exists; the reels folder may not have been created yet. */
async function existingAncestor(dir: string): Promise<string> {
  let current = dir;
  for (;;) {
    try {
      await stat(current);
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) {
        return current;
      }
      current = parent;
    }
  }
}
