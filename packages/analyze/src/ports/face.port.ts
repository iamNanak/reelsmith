import type { EngineError, Result } from '@reelsmith/schema';
import type { MaskRequest } from './support.port.js';

type FaceTrackStatus = 'none' | 'ready' | 'unavailable';

/** Same inputs as a mask: the clip, its folder and its probed facts. */
export type FaceTrackRequest = MaskRequest;

/**
 * Writes `<outDir>/face-track.json` (FaceTrackSchema): the main face, sampled over the clip.
 * 'none' means no face was seen (no file is written). An error never fails the analysis:
 * analyze reports it as a warning and records 'unavailable' (except ABORTED).
 */
export interface FaceTracker {
  track(req: FaceTrackRequest): Promise<Result<FaceTrackStatus, EngineError>>;
}
