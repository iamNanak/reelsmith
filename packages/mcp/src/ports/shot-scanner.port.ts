import type { EngineError, Result } from '@reelsmith/schema';

export interface SceneKeyframe {
  /** Source time of the keyframe, in ms. */
  readonly atMs: number;
  /** The JPEG in the analysis folder. */
  readonly path: string;
  /** The main face's area as a fraction of the frame, when the face track saw one. */
  readonly face?: number | undefined;
}

/** One shot of the source clip, between two hard cuts. */
export interface SceneShot {
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly keyframes: readonly SceneKeyframe[];
  /** Only from an on-device describer; none ships, so the agent's scene notes fill this in. */
  readonly description?: string | undefined;
}

/** Shaped after `createShotScanner` in @reelsmith/analyze. */
export interface ShotScanner {
  /**
   * Shots and keyframes of an analysed clip, cached as shots.json in its analysis folder.
   * Codes: CLIP_NOT_FOUND, TOOL_MISSING, INPUT_CORRUPT, ABORTED.
   */
  scan(req: {
    clipPath: string;
    analysisId: string;
    durationMs: number;
    /** A long source reports each window (`shots 3/12`). */
    onProgress?: (p: { stage: string; percent: number }) => void;
    signal?: AbortSignal;
  }): Promise<Result<SceneShot[], EngineError>>;
}
