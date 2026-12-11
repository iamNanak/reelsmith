import { ok, type Canvas, type EngineError, type FrameRate, type Result } from '@reelsmith/schema';
import { reelSize } from '../domain/canvas.js';
import { draftEncoderCommand, draftSize, type DraftScale } from '../domain/draft-command.js';
import { draftMime } from '../domain/encoder-args.js';
import { linkedAbort } from './frame-stream.js';
import type { EncoderDeps } from './output-checks.js';
import { createReelSink, type FrameSink } from './reel-sink.js';

export interface DraftEncoderRequest {
  /** Final path; `.part` is added while it is written. */
  readonly outPath: string;
  /** Output aspect (default 9:16): render writes RGBA frames of `canvasSize(canvas)`. */
  readonly canvas?: Canvas;
  readonly rate: FrameRate;
  /** Frames render will write into this draft window. */
  readonly frameCount: number;
  readonly scale: DraftScale;
  readonly signal?: AbortSignal;
}

/** A draft window's sink, with the MediaSource type of what it writes. */
export interface DraftSink extends FrameSink {
  readonly mime: string;
}

/**
 * Draft mode: canvas-size RGBA frames in, a silent downscaled fragmented MP4 out (renamed
 * from `.part` on close). No MP4 or QA checks: a draft is thrown away and re-made.
 */
export function openDraftEncoder(
  deps: EncoderDeps,
  req: DraftEncoderRequest,
): Promise<Result<DraftSink, EngineError>> {
  const size = reelSize(req.canvas);
  const partPath = `${req.outPath}.part`;
  const args = draftEncoderCommand({
    size,
    out: draftSize(size, req.scale),
    rate: req.rate,
    encoder: deps.encoders.video,
    partPath,
  });
  const stop = linkedAbort(req.signal);
  const running = deps.runner.spawn(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, stdin: 'pipe' },
  );
  const sink = createReelSink(deps, {
    running,
    stop,
    frameCount: req.frameCount,
    frameRate: req.rate,
    size,
    partPath,
    outPath: req.outPath,
    verify: () => Promise.resolve(ok(true)),
  });
  return Promise.resolve(ok({ ...sink, mime: draftMime(deps.encoders.video) }));
}
