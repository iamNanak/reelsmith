import { join } from 'node:path';
import { FACE_TRACK_FILE } from '@reelsmith/analyze';
import { FaceTrackSchema } from '@reelsmith/schema';
import type { FaceTrackReader } from '../ports/clip-signals.port.js';
import { readJson } from './fs-atomic.js';

/** `<workDir>/<analysisId>/face-track.json`, read only when analyze says it is ready. */
export function createFsFaceTrackReader(workDir: string): FaceTrackReader {
  return {
    read: async (analysis) => {
      if (analysis.faces !== 'ready') return undefined;
      const parsed = FaceTrackSchema.safeParse(
        await readJson(join(workDir, analysis.id, FACE_TRACK_FILE)),
      );
      return parsed.success ? parsed.data.samples : undefined;
    },
  };
}
