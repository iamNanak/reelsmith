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
import type { HdrStrategy } from '../domain/colour-steps.js';
import { reelSize, rgbaFrameBytes } from '../domain/canvas.js';
import { sourceFramesCommand, type SourceFramesSpec } from '../domain/frame-mode.js';
import { frameSpans, type FrameSpanPlan } from '../domain/frame-spans.js';
import type { LutGrade } from '../domain/grade-chain.js';
import type { VideoFacts } from '../domain/probe-facts.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { holdFrames, videoFramesOnGrid } from '../domain/source-length.js';
import { SOURCE_WARNING_TEXT, type SourceWarning } from '../domain/source-warnings.js';
import { checkExit, EncodeFailure, linkedAbort } from './frame-stream.js';
import { measureColour } from './measure-colour.js';
import { nothingKept, type ReelDeps } from './output-checks.js';
import { resolveGrade } from './reel-assets.js';
import { frameCrop, frameCrops, type FrameCrop, type ReframeMode } from './reframe-source.js';
import { resolveFraming } from './source-framing.js';
import { resolveMask, type ResolvedMask } from './source-mask.js';
import { createSourceMemo, type SourceMemo } from './source-memo.js';
import { windowFor } from './source-window.js';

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
  /**
   * The kept frames in order. With `only` (ascending output frame numbers): just those
   * frames, byte-equal to the same frames of the full run, decoded from just before the
   * first; each carries the crop of its own frame number. A bad `only` throws INTERNAL.
   */
  frames(only?: readonly number[]): AsyncIterable<RgbaFrame>;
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

/** The source's probe, through deps.memo when there is one (keyed by path and sha256). */
function probeSource(deps: ReelDeps, req: SourceFramesRequest) {
  const { path, sha256 } = req.analysis.media;
  const probe = (signal?: AbortSignal) => deps.probe.probe(path, signal);
  return deps.memo?.once(`probe|${path}|${sha256}`, probe, req.signal) ?? probe(req.signal);
}

/** The probed video stream and the reframe path: worked out once per source, then shared. */
async function framingFor(deps: ReelDeps, req: SourceFramesRequest, ctx: StreamContext) {
  const probed = await probeSource(deps, req);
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

interface FramesContext extends StreamContext {
  readonly framed: () => Promise<Framing>;
  /** Keeps the first-frame offsets a window needs (deps.memo, or one per source). */
  readonly memo: SourceMemo;
  /** frames(only): the output frames to deliver. */
  readonly only?: readonly number[];
}

interface SpecParts {
  readonly source: Framing;
  readonly videoFrames: number | undefined;
  readonly mask: ResolvedMask;
}

/** The full render's command spec, exactly as before windows existed. */
async function specFor(deps: ReelDeps, req: SourceFramesRequest, ctx: FramesContext & SpecParts) {
  const { video, framing } = ctx.source;
  const { path: reframe, fill } = framing;
  const correction = await correctionFor(deps, req, video);
  const spec: SourceFramesSpec = {
    sourcePath: req.analysis.media.path,
    video,
    plan: ctx.plan,
    rate: ctx.rate,
    size: ctx.size,
    holdFrames: holdFrames(ctx.plan, ctx.videoFrames),
    ...(ctx.mask.input === undefined ? {} : { mask: ctx.mask.input }),
    ...(req.hdr === undefined ? {} : { hdr: req.hdr }),
    ...(ctx.grade === undefined ? {} : { grade: ctx.grade }),
    ...(correction === undefined ? {} : { correction }),
    ...(reframe === undefined ? {} : { reframe }),
    ...(fill === undefined ? {} : { fill }),
  };
  return spec;
}

/** frames(only): the spec plus its window; without `only`, the spec unchanged. */
async function windowedSpec(
  deps: ReelDeps,
  req: SourceFramesRequest,
  ctx: FramesContext & SpecParts & { readonly spec: SourceFramesSpec },
): Promise<SourceFramesSpec> {
  if (ctx.only === undefined) return ctx.spec;
  const { videoFrames, mask } = ctx;
  const window = await windowFor(
    { ...deps, memo: ctx.memo },
    {
      analysis: req.analysis,
      plan: ctx.plan,
      grade: ctx.grade,
      only: ctx.only,
      rate: ctx.rate,
      ...(req.signal === undefined ? {} : { signal: req.signal }),
      ...(mask.input === undefined ? {} : { maskPath: mask.input.path }),
      ...(videoFrames === undefined ? {} : { videoFrames }),
      ...(mask.frames === undefined ? {} : { maskFrames: mask.frames }),
    },
  );
  return { ...ctx.spec, window };
}

async function commandFor(deps: ReelDeps, req: SourceFramesRequest, ctx: FramesContext) {
  const source = await ctx.framed();
  const videoFrames = videoFramesOnGrid(source.video, ctx.rate);
  const mask = await resolveMask(deps.probe, {
    ...req,
    ...ctx,
    ...(videoFrames === undefined ? {} : { videoFrames }),
  });
  const parts = { ...ctx, source, videoFrames, mask };
  const spec = await specFor(deps, req, parts);
  const command = sourceFramesCommand(await windowedSpec(deps, req, { ...parts, spec }));
  const { framing } = source;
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
  const { path, sha256 } = req.analysis.media;
  const { strength } = req.autoColour;
  const measure = (signal?: AbortSignal) =>
    measureColour(deps, {
      sourcePath: path,
      video,
      strength,
      ...(signal === undefined ? {} : { signal }),
    });
  const key = `colour|${path}|${sha256}|${String(strength)}`;
  const measured = await (deps.memo?.once(key, measure, req.signal) ?? measure(req.signal));
  if (!measured.ok) throw new EncodeFailure(measured.error);
  return measured.value;
}

/** The full render's frame number of the k-th frame streamed (`only[k]` for a window). */
function cropIndexOf(only: readonly number[] | undefined, k: number): number {
  return only === undefined ? k : (only[k] ?? k);
}

interface Tail {
  last: Uint8Array | undefined;
  count: number;
  readonly wanted: number;
}

/**
 * After ffmpeg ran out: ending at most SHORT_FRAME_TOLERANCE frames early is a rounding edge
 * at the clip's end, so the last frame repeats (fresh copies); anything shorter is corrupt.
 */
function* shortTail(
  tail: Tail,
  frame: (data: Uint8Array, k: number) => RgbaFrame,
): Generator<RgbaFrame> {
  const missing = tail.wanted - tail.count;
  if (missing > SHORT_FRAME_TOLERANCE || tail.last === undefined) {
    throw new EncodeFailure(
      engineError('INPUT_CORRUPT', `The clip ended ${String(missing)} frames early.`),
    );
  }
  // A strided window repeats its last delivered frame, not the full run's frame N−2.
  for (let k = tail.count; k < tail.wanted; k += 1) yield frame(tail.last.slice(), k);
}

async function* streamFrames(
  deps: ReelDeps,
  req: SourceFramesRequest,
  ctx: FramesContext,
): AsyncGenerator<RgbaFrame> {
  const { args, warnings, framing } = await commandFor(deps, req, ctx);
  for (const warning of warnings) req.onWarning?.(warning);
  const stop = linkedAbort(req.signal);
  const frameBytes = rgbaFrameBytes(ctx.size);
  const reading = deps.runner.spawnFrames(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, frameBytes, ahead: READ_AHEAD_FRAMES },
  );
  const frame = (data: Uint8Array, k: number): RgbaFrame => {
    const crop = frameCrop(framing, cropIndexOf(ctx.only, k));
    return crop === undefined ? { ...ctx.size, data } : { ...ctx.size, data, crop };
  };
  const tail: Tail = { last: undefined, count: 0, wanted: ctx.only?.length ?? ctx.plan.frameCount };
  // A window's ffmpeg has no end bound: it is stopped as soon as the last chosen frame is in.
  const windowDone = () => ctx.only !== undefined && tail.count === tail.wanted;
  let drained = false;
  try {
    for await (const data of reading.frames()) {
      [tail.last, tail.count] = [data, tail.count + 1];
      if (windowDone()) stop.abort();
      yield frame(data, tail.count - 1);
      if (windowDone()) break;
    }
    drained = true;
  } finally {
    // Stop ffmpeg only when the consumer left early. A source that simply ran out of frames
    // must not be aborted here, or its exit reads as ABORTED instead of INPUT_CORRUPT below.
    if (!drained) stop.abort();
  }
  if (windowDone())
    await reading.done(); // our own stop: its 'aborted' exit is no error
  else await checkExit(reading);
  yield* shortTail(tail, frame);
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
  const framed = () => (framing ??= framingFor(deps, req, base));
  const ctx: FramesContext = { ...base, framed, memo: deps.memo ?? createSourceMemo() };
  return ok({
    frameRate: rate.value,
    frameCount: plan.frameCount,
    frames: (only) => streamFrames(deps, req, only === undefined ? ctx : { ...ctx, only }),
    crops: async () => frameCrops((await ctx.framed()).framing, plan.frameCount),
  });
}
