import type { EngineError, Result } from '@reelsmith/schema';

/**
 * Reads analyze's face-track.json (next to person-mask.mkv). It returns the parsed JSON
 * unchecked; render validates it with FaceTrackSchema. FACE_TRACK_UNREADABLE when the file
 * is missing or not JSON.
 */
export interface FaceTrackSource {
  read(path: string): Promise<Result<unknown, EngineError>>;
}
