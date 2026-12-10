import type { EngineError, Result } from '@reelsmith/schema';

/** A B-roll clip's facts, and where its liveliest stretch starts. */
export interface ClipInspection {
  readonly durationMs: number;
  /** Size as shown (after rotation). */
  readonly width: number;
  readonly height: number;
  /** Start of the `spanMs` stretch with the most motion; 0 when the clip is no longer. */
  readonly startMs: number;
}

/** Looks inside the user's own video B-roll (encode's inspectClip in real mode). */
export interface ClipInspector {
  inspect(req: {
    readonly path: string;
    readonly spanMs: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<Result<ClipInspection, EngineError>>;
}
