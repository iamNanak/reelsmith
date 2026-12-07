import { dirname } from 'node:path';
import {
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import type { BackdropMaker, BackdropRequest } from '../../ports/backdrop-maker.port.js';

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export interface BackdropEngine {
  makeBackdrop(req: BackdropRequest): Promise<
    Result<
      {
        readonly outputPath: string;
        readonly durationMs: number;
        readonly frameRate: FrameRate;
        readonly size: CanvasSize;
      },
      EngineError
    >
  >;
}

/**
 * BackdropMaker on encode's `makeBackdrop` (9:16, verified like a reel, renamed from `.part`).
 * The story's work folder is created first; encode never creates folders.
 */
export function createRealBackdropMaker(
  engine: BackdropEngine,
  fs: { ensureDir(dir: string): Promise<void> },
): BackdropMaker {
  return {
    make: async (req) => {
      await fs.ensureDir(dirname(req.outPath));
      const made = await engine.makeBackdrop(req);
      if (!made.ok) {
        return made;
      }
      const { outputPath, durationMs, frameRate, size } = made.value;
      return ok({ path: outputPath, durationMs, frameRate, ...size });
    },
  };
}
