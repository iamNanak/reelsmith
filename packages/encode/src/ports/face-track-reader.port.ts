import type { EngineError, Result } from '@reelsmith/schema';

/**
 * Reads analyze's face-track.json (decision 0007) for auto-reframe. The content comes back
 * unchecked; encode validates it with FaceTrackSchema. An error means "no reframe", never a
 * failed render.
 */
export interface FaceTrackReader {
  read(path: string): Promise<Result<unknown, EngineError>>;
}
