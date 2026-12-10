import {
  engineError,
  err,
  ok,
  type Analysis,
  type Canvas,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Grade,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import type { HdrStrategy } from '../domain/colour-steps.js';
import { reelSize, rgbaFrameBytes } from '../domain/canvas.js';
import { sourceFramesCommand } from '../domain/frame-mode.js';
import { frameSpans, type FrameSpanPlan } from '../domain/frame-spans.js';
import type { LutGrade } from '../domain/grade-chain.js';
import type { VideoFacts } from '../domain/probe-facts.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { holdFrames, videoFramesOnGrid } from '../domain/source-length.js';
import { SOURCE_WARNING_TEXT, type SourceWarning } from '../domain/source-warnings.js';
import { EncodeFailure, linkedAbort } from './frame-stream.js';
import { measureColour } from './measure-colour.js';
import type { FrameReading } from '../ports/process-runner.port.js';
import { nothingKept, type ReelDeps } from './output-checks.js';
import { resolveGrade } from './reel-assets.js';
import { frameCrop, frameCrops, type FrameCrop, type ReframeMode } from './reframe-source.js';
import { resolveFraming } from './source-framing.js';
import { resolveMask } from './source-mask.js';

/* Structurally identical to render's frame ports (0003); encode never imports render. */
export interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  /** Set only when auto-reframe moved the crop: where this frame was cut from. */
  readonly crop?: FrameCrop;
}

export interface FrameSource {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
  frames(): AsyncIterable<RgbaFrame>;
  /**
   * Every output frame's `crop`, index for index, before any frame streams (render places
   * captions and cues from the face up front). Undefined for the centre crop.
   */
  crops(): Promise<readonly FrameCrop[] | undefined>;
}

export interface SourceFramesRequest {
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  /** Person mask from analyze (gray8 FFV1, same frame grid); absent → alpha 255. */
  readonly maskPath?: string;
  readonly signal?: AbortSignal;
  readonly hdr?: HdrStrategy;
  /** Output aspect (default 9:16); frames are `canvasSize(canvas)` RGBA. */
  readonly canvas?: Canvas;
  /** The plan's `grade`, applied to the footage only. Unknown id → LUT_UNKNOWN. */
  readonly grade?: Grade;
  /**
   * analyze's face-track.json. When given and usable, the crop follows the main face (auto-
   * reframe) for the footage and the mask alike, and each frame carries its `crop`. Absent →
   * the centre crop, exactly as before.
   */
  readonly faceTrackPath?: string;
  /**
   * The plan's `reframe`. Absent or `face`: follow `faceTrackPath` as above. `center`: always
   * the centre crop, and frames carry no `crop`.
   */
  readonly reframe?: ReframeMode;
  /**
   * Auto colour correction (white balance, exposure, gentle contrast and saturation from the
   * clip's own key frames), applied before the grade. Absent: the footage is untouched.
   */
  readonly autoColour?: { readonly strength: number };
  /**
   * Called before the first frame of each `frames()` run for each thing worked around
   * (HDR_APPROXIMATE, MASK_SHORT, MASK_NOT_FOUND, MASK_UNREADABLE, REFRAME_NO_FACE_TRACK).
   * The frames still come.
   */
  readonly onWarning?: (warning: SourceWarning) => void;
}

export function frameRateOf(analysis: Analysis): Result<FrameRate, EngineError> {
  const rate = analysis.media.frameRate;
  if (rate !== undefined) return ok(rate);
  return err(
    engineError(
      'FRAME_RATE_UNKNOWN',
      'The analysis has no frame grid (media.frameRate).',
      'Analyze the clip again with the current version.',
    ),
  );
}

/**
 * Frames ffmpeg may run ahead of render. Measured on talking-head-01: 2 left render waiting,
 * 8 gained nothing over 4. Memory stays under (4 + 2) × 8.3 MB at 1080×1920.
 */
const READ_AHEAD_FRAMES = 4;

/** Ending at most one frame early is a rounding edge at the clip's end: repeat the last. */
const SHORT_FRAME_TOLERANCE = 1;

interface StreamContext {
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
  readonly size: CanvasSize;
  readonly grade: LutGrade | undefined;
}

/** The probed video stream and the reframe path: worked out once per source, then shared. */
async function framingFor(deps: ReelDeps, req: SourceFramesRequest, ctx: StreamContext) {
  const probed = await deps.probe.probe(req.analysis.media.path, req.signal);
  if (!probed.ok) throw new EncodeFailure(probed.error);
  const { video } = probed.value;
  if (video === undefined) {
    throw new EncodeFailure(engineError('INPUT_CORRUPT', 'The clip has no video stream.'));
  }
  const display = { width: video.displayWidth, height: video.displayHeight };
  const framing = await resolveFraming(deps, {
    ...ctx,
    ...req,
    reader: deps.faceTracks,
    display,
    sourcePath: req.analysis.media.path,
    durationMs: probed.value.durationMs,
  });
  return { video, framing };
}

type Framing = Awaited<ReturnType<typeof framingFor>>;

async function commandFor(
  deps: ReelDeps,
  req: SourceFramesRequest,
  ctx: StreamContext & { readonly framed: () => Promise<Framing> },
) {
  const { video, framing } = await ctx.framed();
  const videoFrames = videoFramesOnGrid(video, ctx.rate);
  const mask = await resolveMask(deps.probe, {
    ...req,
    ...ctx,
    ...(videoFrames === undefined ? {} : { videoFrames }),
  });
  const { path: reframe, fill } = framing;
  const correction = await correctionFor(deps, req, video);
  const command = sourceFramesCommand({
    sourcePath: req.analysis.media.path,
    video,
    plan: ctx.plan,
    rate: ctx.rate,
    size: ctx.size,
    holdFrames: holdFrames(ctx.plan, videoFrames),
    ...(mask.input === undefined ? {} : { mask: mask.input }),
    ...(req.hdr === undefined ? {} : { hdr: req.hdr }),
    ...(ctx.grade === undefined ? {} : { grade: ctx.grade }),
    ...(correction === undefined ? {} : { correction }),
    ...(reframe === undefined ? {} : { reframe }),
    ...(fill === undefined ? {} : { fill }),
  });
  const colour = command.warnings.map((code) => ({ code, message: SOURCE_WARNING_TEXT[code] }));
  const reframeWarnings = framing.warning === undefined ? [] : [framing.warning];
  return {
    args: command.args,
    warnings: [...colour, ...mask.warnings, ...reframeWarnings],
    framing,
  };
}

/** The clip's auto colour correction when asked for; a failed sample stops the render. */
async function correctionFor(deps: ReelDeps, req: SourceFramesRequest, video: VideoFacts) {
  if (req.autoColour === undefined) return undefined;
  const measured = await measureColour(deps, {
    sourcePath: req.analysis.media.path,
    video,
    strength: req.autoColour.strength,
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  });
  if (!measured.ok) throw new EncodeFailure(measured.error);
  return measured.value;
}

/**
 * After the last frame: how ffmpeg ended. A failed exit is classified even when it cut a frame
 * short (a crash mid-frame); a clean exit that left a partial frame means unreadable output.
 */
async function checkExit(reading: FrameReading): Promise<void> {
  const exit = await reading.done();
  if (!exit.ok) throw new EncodeFailure(classifyFfmpegFailure(exit.error));
  if (exit.value.partialBytes !== 0) {
    throw new EncodeFailure(engineError('INPUT_CORRUPT', 'The clip ended mid-frame.'));
  }
}

async function* streamFrames(
  deps: ReelDeps,
  req: SourceFramesRequest,
  ctx: StreamContext & { readonly framed: () => Promise<Framing> },
): AsyncGenerator<RgbaFrame> {
  const { args, warnings, framing } = await commandFor(deps, req, ctx);
  for (const warning of warnings) req.onWarning?.(warning);
  const stop = linkedAbort(req.signal);
  const frameBytes = rgbaFrameBytes(ctx.size);
  const reading = deps.runner.spawnFrames(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, frameBytes, ahead: READ_AHEAD_FRAMES },
  );
  let count = 0;
  const frame = (data: Uint8Array): RgbaFrame => {
    const crop = frameCrop(framing, count);
    return crop === undefined ? { ...ctx.size, data } : { ...ctx.size, data, crop };
  };
  let last: Uint8Array | undefined;
  let drained = false;
  try {
    for await (const data of reading.frames()) {
      last = data;
      const next = frame(data);
      count += 1;
      yield next;
    }
    drained = true;
  } finally {
    // Stop ffmpeg only when the consumer left early. A source that simply ran out of frames
    // must not be aborted here, or its exit reads as ABORTED instead of INPUT_CORRUPT below.
    if (!drained) stop.abort();
  }
  await checkExit(reading);
  const missing = ctx.plan.frameCount - count;
  if (missing > SHORT_FRAME_TOLERANCE || last === undefined) {
    throw new EncodeFailure(
      engineError('INPUT_CORRUPT', `The clip ended ${String(missing)} frames early.`),
    );
  }
  for (let i = 0; i < missing; i += 1, count += 1) yield frame(last.slice());
}

/**
 * Kept source frames as canvas-size RGBA (alpha = person mask, or 255), ready for render.
 * Nothing runs until `frames()` is iterated; breaking out of the loop stops ffmpeg.
 */
export function openSourceFrames(
  deps: ReelDeps,
  req: SourceFramesRequest,
): Result<FrameSource, EngineError> {
  const rate = frameRateOf(req.analysis);
  if (!rate.ok) return rate;
  const plan = frameSpans(req.timeline.segments, { rate: rate.value, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const grade = resolveGrade(deps.assets, req.grade, {
    timeline: req.timeline,
    rate: rate.value,
    frameCount: plan.frameCount,
  });
  if (!grade.ok) return grade;
  const base = { plan, rate: rate.value, size: reelSize(req.canvas), grade: grade.value };
  let framing: Promise<Framing> | undefined;
  const ctx = { ...base, framed: () => (framing ??= framingFor(deps, req, base)) };
  return ok({
    frameRate: rate.value,
    frameCount: plan.frameCount,
    frames: () => streamFrames(deps, req, ctx),
    crops: async () => frameCrops((await ctx.framed()).framing, plan.frameCount),
  });
}
