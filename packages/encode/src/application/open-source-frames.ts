import {
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type FrameRate,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { classifyFfmpegFailure } from '../domain/classify-failure.js';
import type { HdrStrategy } from '../domain/colour-steps.js';
import { REEL_SIZE } from '../domain/cover-fit.js';
import { RGBA_FRAME_BYTES, sourceFramesCommand } from '../domain/frame-mode.js';
import { frameSpans, type FrameSpanPlan } from '../domain/frame-spans.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { SOURCE_WARNING_TEXT, type SourceWarning } from '../domain/source-warnings.js';
import { EncodeFailure, fixedSizeFrames, linkedAbort } from './frame-stream.js';
import { nothingKept, type ReelDeps } from './output-checks.js';
import { resolveMask } from './source-mask.js';

/* Structurally identical to render's frame ports (0003); encode never imports render. */
export interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface FrameSource {
  readonly frameRate: FrameRate;
  readonly frameCount: number;
  frames(): AsyncIterable<RgbaFrame>;
}

export interface SourceFramesRequest {
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  /** Person mask from analyze (gray8 FFV1, same frame grid); absent → alpha 255. */
  readonly maskPath?: string;
  readonly signal?: AbortSignal;
  readonly hdr?: HdrStrategy;
  /**
   * Called before the first frame of each `frames()` run for each thing worked around
   * (HDR_APPROXIMATE, MASK_SHORT, MASK_NOT_FOUND, MASK_UNREADABLE). The frames still come.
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

/** Ending at most one frame early is a rounding edge at the clip's end: repeat the last. */
const SHORT_FRAME_TOLERANCE = 1;

interface StreamContext {
  readonly plan: FrameSpanPlan;
  readonly rate: FrameRate;
}

async function commandFor(deps: ReelDeps, req: SourceFramesRequest, ctx: StreamContext) {
  const probed = await deps.probe.probe(req.analysis.media.path, req.signal);
  if (!probed.ok) throw new EncodeFailure(probed.error);
  const { video } = probed.value;
  if (video === undefined) {
    throw new EncodeFailure(engineError('INPUT_CORRUPT', 'The clip has no video stream.'));
  }
  const mask = await resolveMask(deps.probe, { ...req, ...ctx });
  const command = sourceFramesCommand({
    sourcePath: req.analysis.media.path,
    video,
    plan: ctx.plan,
    rate: ctx.rate,
    ...(mask.input === undefined ? {} : { mask: mask.input }),
    ...(req.hdr === undefined ? {} : { hdr: req.hdr }),
  });
  const colour = command.warnings.map((code) => ({ code, message: SOURCE_WARNING_TEXT[code] }));
  return { args: command.args, warnings: [...colour, ...mask.warnings] };
}

async function* streamFrames(
  deps: ReelDeps,
  req: SourceFramesRequest,
  ctx: StreamContext,
): AsyncGenerator<RgbaFrame> {
  const { args, warnings } = await commandFor(deps, req, ctx);
  for (const warning of warnings) req.onWarning?.(warning);
  const stop = linkedAbort(req.signal);
  const running = deps.runner.spawn({ file: deps.ffmpegPath, args }, { signal: stop.signal });
  const stdout = running.stdout as AsyncIterable<Uint8Array>;
  const frame = (data: Uint8Array): RgbaFrame => ({ ...REEL_SIZE, data });
  let last: Uint8Array | undefined;
  let count = 0;
  try {
    for await (const data of fixedSizeFrames(stdout, RGBA_FRAME_BYTES)) {
      last = data;
      count += 1;
      yield frame(data);
    }
  } finally {
    if (count < ctx.plan.frameCount) stop.abort();
  }
  const exit = await running.done();
  if (!exit.ok) throw new EncodeFailure(classifyFfmpegFailure(exit.error));
  const missing = ctx.plan.frameCount - count;
  if (missing > SHORT_FRAME_TOLERANCE || last === undefined) {
    throw new EncodeFailure(
      engineError('INPUT_CORRUPT', `The clip ended ${String(missing)} frames early.`),
    );
  }
  for (let i = 0; i < missing; i += 1) yield frame(last.slice());
}

/**
 * Kept source frames as 1080×1920 RGBA (alpha = person mask, or 255), ready for render.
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
  const ctx = { plan, rate: rate.value };
  return ok({
    frameRate: rate.value,
    frameCount: plan.frameCount,
    frames: () => streamFrames(deps, req, ctx),
  });
}
