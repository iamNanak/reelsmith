import {
  err,
  ok,
  type Analysis,
  type Canvas,
  type EngineError,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { reelSize } from '../domain/canvas.js';
import { frameSpans } from '../domain/frame-spans.js';
import { overlayEncoderCommand } from '../domain/overlay-command.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import { verifyOverlay } from '../domain/verify-output.js';
import { linkedAbort } from './frame-stream.js';
import { frameRateOf } from './open-source-frames.js';
import { nothingKept, type PartFile, type ProgressFn, type ReelDeps } from './output-checks.js';
import { createReelSink, type FrameSink } from './reel-sink.js';

export interface OverlayEncoderRequest {
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  /** Final `.mov` path; `.part` is added while it is written. */
  readonly outPath: string;
  /** Output aspect (default 9:16): render writes RGBA frames of `canvasSize(canvas)`. */
  readonly canvas?: Canvas;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

/**
 * The graphics layer's sink: transparent canvas-size RGBA frames in, the reel's frame count on
 * its exact grid, out as ProRes 4444 with alpha (no sound), verified and renamed on close.
 */
export function openOverlayEncoder(
  deps: ReelDeps,
  req: OverlayEncoderRequest,
): Result<FrameSink, EngineError> {
  const rate = frameRateOf(req.analysis);
  if (!rate.ok) return rate;
  const plan = frameSpans(req.timeline.segments, { rate: rate.value, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const size = reelSize(req.canvas);
  const partPath = `${req.outPath}.part`;
  const args = overlayEncoderCommand({ size, rate: rate.value, partPath });
  const stop = linkedAbort(req.signal);
  const running = deps.runner.spawn(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, stdin: 'pipe' },
  );
  const frameCount = plan.frameCount;
  return ok(
    createReelSink(deps, {
      running,
      stop,
      frameCount,
      frameRate: rate.value,
      size,
      partPath,
      outPath: req.outPath,
      ...(req.onProgress === undefined ? {} : { onProgress: req.onProgress }),
      verify: async (part: PartFile) => {
        const facts = await deps.probe.probe(part.path);
        return facts.ok ? verifyOverlay(facts.value, part) : facts;
      },
    }),
  );
}
