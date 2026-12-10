import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { bestMotionStartMs, frameChanges, motionSampleArgs } from '../domain/clip-frames.js';
import type { ClipFramesDeps } from './open-clip-frames.js';
import { runTool } from './run-tool.js';

export interface InspectClipRequest {
  /** Absolute path of an MP4 or MOV. */
  readonly path: string;
  /** How long the clip will be on screen; the start is picked for the most motion in it. */
  readonly spanMs: number;
  readonly signal?: AbortSignal;
}

export interface ClipInfo {
  readonly durationMs: number;
  /** Size as shown (after rotation). */
  readonly width: number;
  readonly height: number;
  /** Where the liveliest `spanMs` of the clip starts; 0 when it is no longer than that. */
  readonly startMs: number;
}

const MOTION_FPS = 4;
const MOTION_SIZE = { width: 32, height: 18 };
/** Motion is measured over the first two minutes at most. */
const MAX_SCAN_MS = 120_000;

async function motionStart(deps: ClipFramesDeps, req: InspectClipRequest): Promise<number> {
  const args = motionSampleArgs({
    path: req.path,
    fps: MOTION_FPS,
    size: MOTION_SIZE,
    maxMs: MAX_SCAN_MS,
  });
  const options = req.signal === undefined ? {} : { signal: req.signal };
  const run = await runTool(deps, { tool: 'ffmpeg', args, options });
  if (!run.ok) return 0;
  const changes = frameChanges(run.value.stdout, MOTION_SIZE.width * MOTION_SIZE.height);
  return bestMotionStartMs(changes, { fps: MOTION_FPS, spanMs: req.spanMs });
}

/** A B-roll clip's length and shape, and where its liveliest stretch of `spanMs` starts. */
export async function inspectClip(
  deps: ClipFramesDeps,
  req: InspectClipRequest,
): Promise<Result<ClipInfo, EngineError>> {
  const probed = await deps.probe.probe(req.path, req.signal);
  if (!probed.ok) return probed;
  const { video } = probed.value;
  if (video === undefined) {
    return err(engineError('CLIP_NO_VIDEO', 'The file has no video stream to show.'));
  }
  const durationMs = video.durationMs ?? probed.value.durationMs;
  const startMs = durationMs > req.spanMs ? await motionStart(deps, req) : 0;
  return ok({
    durationMs,
    width: video.displayWidth,
    height: video.displayHeight,
    startMs: Math.min(startMs, Math.max(0, durationMs - req.spanMs)),
  });
}
