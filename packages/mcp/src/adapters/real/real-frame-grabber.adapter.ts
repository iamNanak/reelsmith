import type { EngineError, Result } from '@reelsmith/schema';
import type { FrameGrabber, GrabRequest, Still } from '../../ports/frame-grabber.port.js';

/** The slice of @reelsmith/encode's `Encode` this adapter uses. */
export interface GrabEngine {
  grabFrames(req: GrabRequest): Promise<Result<Still[], EngineError>>;
}

/** FrameGrabber on encode's `grabFrames` (≤ 8 stills, ≤ 400 KB each, never upscaled). */
export function createRealFrameGrabber(engine: GrabEngine): FrameGrabber {
  return { grab: (req) => engine.grabFrames(req) };
}
