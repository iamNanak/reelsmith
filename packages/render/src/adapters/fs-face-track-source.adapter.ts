import { readFile } from 'node:fs/promises';
import { engineError, err, ok } from '@reelsmith/schema';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';

/** face-track.json from disk. */
export function createFsFaceTrackSource(): FaceTrackSource {
  return {
    async read(path) {
      try {
        return ok(JSON.parse(await readFile(path, 'utf8')) as unknown);
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        return err(engineError('FACE_TRACK_UNREADABLE', `face-track.json unreadable: ${detail}`));
      }
    },
  };
}
