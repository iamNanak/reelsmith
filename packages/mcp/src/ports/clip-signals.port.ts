import type { Analysis, EngineError, Result } from '@reelsmith/schema';
import type { FaceSample } from '../domain/clip-signals.js';
import type { LoudnessTrack } from '../domain/loudness.js';

/** Shaped after `createLoudnessScanner` in @reelsmith/analyze. */
export interface LoudnessScanner {
  /**
   * The source's loudness per step, cached as loudness.json in its analysis folder.
   * Codes: CLIP_NOT_FOUND, TOOL_MISSING, INPUT_CORRUPT, ABORTED.
   */
  scan(req: {
    clipPath: string;
    analysisId: string;
    durationMs: number;
    signal?: AbortSignal;
  }): Promise<Result<LoudnessTrack, EngineError>>;
}

/** The analysis's face track (face-track.json); undefined when it has none or it is unreadable. */
export interface FaceTrackReader {
  read(analysis: Analysis): Promise<readonly FaceSample[] | undefined>;
}
