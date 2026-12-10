import type { EngineError, Result } from '@reelsmith/schema';

export interface CutClip {
  readonly path: string;
  /** Source time of the cut file's 0. */
  readonly offsetMs: number;
  /** copy: from a keyframe, no quality loss; encode: re-encoded frame-exact. */
  readonly mode: 'copy' | 'encode';
}

/** Cuts one span of a long source into its own MP4 (shaped after encode's `cutSpan`). */
export interface ClipCutter {
  /** CLIP_NOT_FOUND, CLIP_NO_VIDEO, TOOL_MISSING, INPUT_CORRUPT, DISK_FULL or ABORTED. */
  cut(req: {
    readonly sourcePath: string;
    readonly startMs: number;
    readonly endMs: number;
    readonly outPath: string;
    readonly signal?: AbortSignal;
  }): Promise<Result<CutClip, EngineError>>;
}
