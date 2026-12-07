import { stillColour, type StillColour } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { Size } from '../domain/cover-fit.js';
import {
  checkGrabRequest,
  clampTimes,
  frameMsOf,
  grabArgs,
  jpegAttempts,
  type JpegAttempt,
  lastFrameArgs,
  lastFrameMs,
  MAX_JPEG_BYTES,
  stillSize,
} from '../domain/grab-frames.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { linkedAbort } from './frame-stream.js';
import { runTool, type ToolDeps } from './run-tool.js';

export interface GrabFramesRequest {
  /** Absolute path of a clip or a finished reel. */
  readonly path: string;
  /** Times in ms; ≤ 8 after duplicates are removed; past the end means the last frame. */
  readonly atMs: readonly number[];
  /** Longest edge of each JPEG in pixels (16–4096); a smaller source is not upscaled. */
  readonly maxSize: number;
  readonly signal?: AbortSignal;
}

export interface GrabbedFrame {
  /** The requested time, or the last frame's time when the request was past the end. */
  readonly atMs: number;
  /** A baseline JPEG of at most 400 KB. */
  readonly jpeg: Uint8Array;
}

export interface GrabDeps extends ToolDeps {
  readonly probe: SourceProbe;
}

interface GrabContext {
  readonly deps: GrabDeps;
  readonly path: string;
  readonly size: Size;
  /** From the one probe per call: how every still reads the stream's colours. */
  readonly colour: StillColour;
  readonly windowMs: number;
  readonly signal: AbortSignal;
}

/** ffmpeg runs side by side: enough to hide seek latency without starving the machine. */
const PARALLEL_GRABS = 4;

const aborted = (): EngineError => engineError('ABORTED', 'The frame grab was cancelled.');

async function ffmpegJpeg(
  ctx: GrabContext,
  args: string[],
): Promise<Result<Uint8Array, EngineError>> {
  const result = await runTool(ctx.deps, { tool: 'ffmpeg', args, options: { signal: ctx.signal } });
  return result.ok ? ok(result.value.stdout) : result;
}

/** One JPEG at `atMs`; when the seek lands past the last frame, the last frame instead. */
async function encodeStill(ctx: GrabContext, atMs: number, attempt: JpegAttempt) {
  const spec = { path: ctx.path, colour: ctx.colour, ...attempt };
  const seeked = await ffmpegJpeg(ctx, grabArgs({ ...spec, atMs }));
  if (!seeked.ok || seeked.value.length > 0) return seeked;
  const last = await ffmpegJpeg(ctx, lastFrameArgs({ ...spec, windowMs: ctx.windowMs }));
  if (!last.ok || last.value.length > 0) return last;
  return err(engineError('INPUT_CORRUPT', 'No video frame could be decoded from the clip.'));
}

/** Lowers the JPEG quality (then, rarely, the size) step by step until it fits in 400 KB. */
async function grabOne(ctx: GrabContext, atMs: number): Promise<Result<GrabbedFrame, EngineError>> {
  for (const attempt of jpegAttempts(ctx.size)) {
    const jpeg = await encodeStill(ctx, atMs, attempt);
    if (!jpeg.ok) return jpeg;
    if (jpeg.value.length <= MAX_JPEG_BYTES) return ok({ atMs, jpeg: jpeg.value });
  }
  return err(
    engineError('GRAB_TOO_LARGE', 'A still stayed over 400 KB even at the smallest size.'),
  );
}

/** Grabs `times` with at most PARALLEL_GRABS at once; the first failure stops the rest. */
async function grabAll(
  ctx: GrabContext,
  times: readonly number[],
  stop: AbortController,
): Promise<Result<GrabbedFrame[], EngineError>> {
  const stills: GrabbedFrame[] = new Array<GrabbedFrame>(times.length);
  // Shared by the workers; the first failure wins (later ones are just ABORTED echoes).
  const state: { next: number; failure?: EngineError } = { next: 0 };
  const worker = async (): Promise<void> => {
    while (state.next < times.length && state.failure === undefined) {
      const index = state.next++;
      const result = await grabOne(ctx, times[index] ?? 0);
      if (result.ok) stills[index] = result.value;
      else {
        state.failure ??= result.error;
        stop.abort();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_GRABS, times.length) }, worker));
  return state.failure === undefined ? ok(stills) : err(state.failure);
}

async function contextFor(
  deps: GrabDeps,
  req: GrabFramesRequest,
  signal: AbortSignal,
): Promise<Result<{ ctx: GrabContext; lastMs: number }, EngineError>> {
  const probed = await deps.probe.probe(req.path, signal);
  if (!probed.ok) return probed;
  const { video, durationMs } = probed.value;
  if (video === undefined) {
    return err(engineError('CLIP_NO_VIDEO', 'The file has no video stream to take frames from.'));
  }
  const display = { width: video.displayWidth, height: video.displayHeight };
  const windowMs = Math.max(100, Math.ceil(3 * frameMsOf(video)));
  const size = stillSize(display, req.maxSize);
  const ctx = { deps, path: req.path, size, colour: stillColour(video), windowMs, signal };
  return ok({ ctx, lastMs: lastFrameMs(video, durationMs) });
}

/**
 * Stills of a clip or reel as JPEGs, one ffmpeg run per time (input seeking), in request
 * order after duplicates are removed. Times past the end give the last frame.
 */
export async function grabFrames(
  deps: GrabDeps,
  req: GrabFramesRequest,
): Promise<Result<GrabbedFrame[], EngineError>> {
  if (req.signal?.aborted === true) return err(aborted());
  const checked = checkGrabRequest(req);
  if (!checked.ok || checked.value.length === 0) return checked.ok ? ok([]) : checked;
  const stop = linkedAbort(req.signal);
  const setup = await contextFor(deps, req, stop.signal);
  if (!setup.ok) return setup;
  const times = clampTimes(checked.value, setup.value.lastMs);
  // A cancel kills the running ffmpeg; the runner reports it and it comes back as ABORTED.
  return grabAll(setup.value.ctx, times, stop);
}
