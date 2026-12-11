import { copyFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import type { ClipCutter } from '../../ports/clip-cutter.port.js';

/** "Cuts" by copying the whole source (the fake analyzer reads no media), offset = start. */
export function createFakeClipCutter(): ClipCutter {
  return {
    cut: async ({ sourcePath, startMs, outPath, signal }) => {
      if (signal?.aborted === true) return err(engineError('ABORTED', 'The cut was cancelled.'));
      await mkdir(dirname(outPath), { recursive: true });
      try {
        await copyFile(sourcePath, outPath);
      } catch {
        return err(engineError('CLIP_NOT_FOUND', `No file at ${sourcePath}.`));
      }
      return ok({ path: outPath, offsetMs: startMs, mode: 'copy' });
    },
  };
}
