import type { EngineError, FaceTrack, Result, TimeRange } from '@reelsmith/schema';
import type { ShotsFile } from '../domain/shots.js';

/** Finds hard cuts in a clip (ffmpeg scdet). */
export interface ShotDetector {
  /**
   * Scene-change times in source ms, sorted; with a range, only cuts inside it.
   * CLIP_NOT_FOUND, TOOL_MISSING, INPUT_CORRUPT or ABORTED.
   */
  detect(req: {
    input: string;
    range?: TimeRange;
    signal?: AbortSignal;
  }): Promise<Result<number[], EngineError>>;
}

/** shots.json and face-track.json in an analysis folder. */
export interface ShotStore {
  /** Undefined when missing, unreadable or of an older SHOTS_VERSION. */
  load(dir: string): Promise<ShotsFile | undefined>;
  save(dir: string, file: ShotsFile): Promise<void>;
  /** Undefined when the analysis has no face track. */
  loadFaceTrack(dir: string): Promise<FaceTrack | undefined>;
}

/**
 * Describes what is on screen in a keyframe. No adapter ships: the user's agent describes
 * keyframes itself. An on-device captioning model can implement this later (it would be an
 * optional download, so it needs the user's OK).
 */
export interface SceneDescriber {
  /** A one-line description, or undefined when the model has nothing to say. */
  describe(req: {
    keyframePath: string;
    signal?: AbortSignal;
  }): Promise<Result<string | undefined, EngineError>>;
}
