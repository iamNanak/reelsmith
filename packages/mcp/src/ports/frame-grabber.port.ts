import type { EngineError, Result } from '@reelsmith/schema';

export interface Still {
  readonly atMs: number;
  readonly jpeg: Uint8Array;
}

export interface GrabRequest {
  readonly path: string;
  readonly atMs: readonly number[];
  /** Longest edge in pixels. */
  readonly maxSize: number;
  readonly signal?: AbortSignal;
}

/** Shaped after `grabFrames` in @reelsmith/encode (0003). */
export interface FrameGrabber {
  grab(req: GrabRequest): Promise<Result<Still[], EngineError>>;
}
