import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ClipCutter } from '../../ports/clip-cutter.port.js';

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export interface CutEngine {
  cutSpan(req: {
    input: string;
    outPath: string;
    startMs: number;
    endMs: number;
    signal?: AbortSignal;
  }): Promise<Result<{ path: string; offsetMs: number; mode: 'copy' | 'encode' }, EngineError>>;
}

/** ClipCutter on encode's `cutSpan` (LGPL FFmpeg: stream copy, else the OS encoder). */
export function createRealClipCutter(engine: CutEngine): ClipCutter {
  return {
    cut: async ({ sourcePath, startMs, endMs, outPath, signal }) => {
      await mkdir(dirname(outPath), { recursive: true });
      const cut = await engine.cutSpan({
        input: sourcePath,
        outPath,
        startMs,
        endMs,
        ...(signal === undefined ? {} : { signal }),
      });
      if (!cut.ok) return cut;
      const { path, offsetMs, mode } = cut.value;
      return ok({ path, offsetMs, mode });
    },
  };
}
