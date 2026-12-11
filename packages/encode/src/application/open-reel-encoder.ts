import {
  err,
  ok,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { reelSize } from '../domain/canvas.js';
import { reelEncoderCommand } from '../domain/frame-mode.js';
import { frameSpans } from '../domain/frame-spans.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { linkedAbort } from './frame-stream.js';
import { frameRateOf } from './open-source-frames.js';
import { checkSpace, nothingKept, type EncoderDeps } from './output-checks.js';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import { prepareReelAudio, type ReelEncoderRequest } from './reel-audio-prep.js';
import { createReelSink, type FrameSink, type SinkSetup } from './reel-sink.js';

export type { ReelEncoderRequest } from './reel-audio-prep.js';

interface EncoderStart {
  readonly audio: ReelAudioSpec;
  readonly rate: FrameRate;
  readonly size: CanvasSize;
  readonly loudness: LoudnormMeasurement;
}

/** Spawns ffmpeg reading RGBA frames on stdin and wraps it in a FrameSink. */
function startEncoder(deps: EncoderDeps, req: ReelEncoderRequest, start: EncoderStart): FrameSink {
  const partPath = `${req.outPath}.part`;
  const args = reelEncoderCommand({
    ...start,
    audio: { ...start.audio, sourceInput: 1 },
    partPath,
    encoders: deps.encoders,
  });
  const stop = linkedAbort(req.signal);
  const running = deps.runner.spawn(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, stdin: 'pipe' },
  );
  return createReelSink(deps, {
    running,
    stop,
    frameCount: start.audio.plan.frameCount,
    frameRate: start.rate,
    size: start.size,
    partPath,
    outPath: req.outPath,
    ...(req.onProgress === undefined ? {} : { onProgress: req.onProgress }),
    ...qaSetup(req, start),
  });
}

function qaSetup(req: ReelEncoderRequest, start: EncoderStart): Pick<SinkSetup, 'qa'> {
  const { onWarning } = req;
  if (onWarning === undefined) return {};
  const check = {
    size: start.size,
    rate: start.rate,
    plan: start.audio.plan,
    sourcePath: start.audio.sourcePath,
    sourceHasAudio: start.audio.sourceHasAudio,
    hasMusic: start.audio.music !== undefined,
    ...(req.heldRanges === undefined ? {} : { held: req.heldRanges }),
  };
  return { qa: { check, onWarning, ...(req.signal === undefined ? {} : { signal: req.signal }) } };
}

/**
 * Frame mode: render writes finished canvas-size RGBA frames; this encodes them with the
 * clip's cut audio plus any sound effects (two-pass loudness) into `<outPath>.part`, and on
 * close verifies and renames it. Loudness pass 1 runs before the sink is returned.
 */
export async function openReelEncoder(
  deps: EncoderDeps,
  req: ReelEncoderRequest,
): Promise<Result<FrameSink, EngineError>> {
  const rate = frameRateOf(req.analysis);
  if (!rate.ok) return rate;
  const plan = frameSpans(req.timeline.segments, { rate: rate.value, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const space = await checkSpace(deps.fs, { outPath: req.outPath, frameRate: rate.value }, plan);
  if (space !== undefined) return err(space);
  const prepared = await prepareReelAudio(deps, req);
  if (!prepared.ok) return prepared;
  const size = reelSize(req.canvas);
  return ok(startEncoder(deps, req, { ...prepared.value, size }));
}
