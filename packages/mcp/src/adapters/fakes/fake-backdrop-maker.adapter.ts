import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import type { BackdropMaker } from '../../ports/backdrop-maker.port.js';

/** Voiceover length the fake pretends every recording has. */
export const FAKE_VOICEOVER_MS = 4_000;

/**
 * Writes a small placeholder file instead of a video: enough for the story flow's freshness
 * checks and hashes. Length: the asked length, or lead-in + 4 s + tail for a voiceover.
 */
export function createFakeBackdropMaker(): BackdropMaker {
  return {
    make: async (req) => {
      const { length } = req;
      const durationMs =
        length.kind === 'fixed'
          ? length.durationMs
          : length.leadInMs + FAKE_VOICEOVER_MS + length.tailMs;
      if (durationMs > req.maxDurationMs) {
        return err(engineError('STORY_TOO_LONG', `The story would run ${String(durationMs)} ms.`));
      }
      const frames = Math.ceil((durationMs * req.frameRate.num) / (req.frameRate.den * 1000));
      await mkdir(dirname(req.outPath), { recursive: true });
      await writeFile(`${req.outPath}.part`, `reelsmith fake backdrop ${req.colors.join(' ')}\n`);
      await rename(`${req.outPath}.part`, req.outPath);
      req.onProgress?.({ stage: 'backdrop', percent: 100 });
      const exactMs = Math.floor((frames * req.frameRate.den * 1000) / req.frameRate.num);
      return ok({
        path: req.outPath,
        durationMs: exactMs,
        frameRate: req.frameRate,
        width: 1080,
        height: 1920,
      });
    },
  };
}
