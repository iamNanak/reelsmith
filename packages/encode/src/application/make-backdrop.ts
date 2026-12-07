import {
  engineError,
  err,
  ok,
  type Canvas,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import {
  backdropFrameCount,
  buildBackdropCommand,
  ffmpegColours,
  type BackdropVoiceover,
} from '../domain/backdrop-command.js';
import { reelSize } from '../domain/canvas.js';
import { frameToMs } from '../domain/rational.js';
import { progressPercent } from '../domain/source-reel-command.js';
import type { VerifiedOutput } from '../domain/verify-output.js';
import { verifyPart, type EncoderDeps, type ProgressFn, type ReelDeps } from './output-checks.js';
import { runTool } from './run-tool.js';

/** How long the backdrop runs: a fixed length, or the voiceover's length plus padding. */
export type BackdropLength =
  | { readonly kind: 'fixed'; readonly durationMs: number }
  | {
      readonly kind: 'voiceover';
      /** Absolute path to the user's own audio file (local only). */
      readonly path: string;
      readonly leadInMs: number;
      readonly tailMs: number;
    };

export interface BackdropRequest {
  /** Final path. `.part` is written first and renamed after it passes its checks. */
  readonly outPath: string;
  /** Two to eight `#rrggbb` colours, dark first (story mode picks them from the style). */
  readonly colors: readonly string[];
  /** The clip's frame grid; story mode uses 30 fps. */
  readonly frameRate: FrameRate;
  /** Picture shape (default 9:16); the size comes from schema's `canvasSize`. */
  readonly canvas?: Canvas;
  readonly length: BackdropLength;
  /** Longer backdrops fail with STORY_TOO_LONG before anything is encoded. */
  readonly maxDurationMs?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: ProgressFn;
}

export interface BackdropResult extends VerifiedOutput {
  readonly outputPath: string;
  readonly frameRate: FrameRate;
  /** Whole ms covered by the frames (never shorter than asked). */
  readonly durationMs: number;
  readonly size: CanvasSize;
}

interface Timing {
  readonly durationMs: number;
  readonly voiceover?: BackdropVoiceover;
}

async function resolveTiming(
  deps: ReelDeps,
  req: BackdropRequest,
): Promise<Result<Timing, EngineError>> {
  const { length } = req;
  if (length.kind === 'fixed') {
    return ok({ durationMs: length.durationMs });
  }
  const probed = await deps.probe.probe(length.path, req.signal);
  if (!probed.ok) return probed;
  const { audio } = probed.value;
  if (audio === undefined) {
    return err(
      engineError(
        'VOICEOVER_NO_AUDIO',
        `The voiceover ${length.path} has no audio track.`,
        'Pass an audio file (or a video with sound) recorded by the user.',
      ),
    );
  }
  const voiceMs = audio.durationMs ?? probed.value.durationMs;
  const durationMs = length.leadInMs + voiceMs + length.tailMs;
  return ok({ durationMs, voiceover: { path: length.path, delayMs: length.leadInMs } });
}

function checkLength(timing: Timing, req: BackdropRequest): Result<Timing, EngineError> {
  const max = req.maxDurationMs;
  if (timing.durationMs <= 0 || !Number.isFinite(timing.durationMs)) {
    return err(engineError('BACKDROP_INVALID', 'A backdrop needs a positive length.'));
  }
  if (max === undefined || timing.durationMs <= max) return ok(timing);
  const seconds = (ms: number): string => `${String(Math.round(ms / 1000))} s`;
  return err(
    engineError(
      'STORY_TOO_LONG',
      `The story would run ${seconds(timing.durationMs)}; the limit is ${seconds(max)}.`,
      timing.voiceover === undefined
        ? 'Shorten the script or split it into parts.'
        : 'Use a shorter voiceover, or split the story into parts.',
    ),
  );
}

async function encodePart(
  deps: EncoderDeps,
  req: BackdropRequest,
  spec: { colors: string[]; timing: Timing; frameCount: number; partPath: string },
): Promise<Result<void, EngineError>> {
  const args = buildBackdropCommand({
    size: reelSize(req.canvas),
    rate: req.frameRate,
    frameCount: spec.frameCount,
    colors: spec.colors,
    partPath: spec.partPath,
    encoders: deps.encoders,
    ...(spec.timing.voiceover === undefined ? {} : { voiceover: spec.timing.voiceover }),
  });
  const onStderrLine = (line: string): void => {
    const percent = progressPercent(line, spec.frameCount);
    if (percent !== undefined) req.onProgress?.({ stage: 'backdrop', percent });
  };
  const options = { onStderrLine, ...(req.signal === undefined ? {} : { signal: req.signal }) };
  const run = await runTool(deps, { tool: 'ffmpeg', args, options });
  return run.ok ? ok(undefined) : run;
}

/**
 * Story mode: writes a no-footage clip (slowly turning gradient, silence or the voiceover)
 * that the rest of the pipeline treats like any analysed clip. Encoded to `<outPath>.part`,
 * checked with ffprobe like a reel, then renamed; on any failure the `.part` is removed.
 */
export async function makeBackdrop(
  deps: EncoderDeps,
  req: BackdropRequest,
): Promise<Result<BackdropResult, EngineError>> {
  const colors = ffmpegColours(req.colors);
  if (!colors.ok) return colors;
  const resolved = await resolveTiming(deps, req);
  const timing = resolved.ok ? checkLength(resolved.value, req) : resolved;
  if (!timing.ok) return timing;
  const frameCount = backdropFrameCount(timing.value.durationMs, req.frameRate);
  const partPath = `${req.outPath}.part`;
  const spec = { colors: colors.value, timing: timing.value, frameCount, partPath };
  const encoded = await encodePart(deps, req, spec);
  const size = reelSize(req.canvas);
  const part = { path: partPath, frameCount, frameRate: req.frameRate, size };
  const verified = encoded.ok ? await verifyPart(deps, part, req.signal) : encoded;
  if (!verified.ok) {
    await deps.fs.remove(partPath);
    return verified;
  }
  await deps.fs.rename(partPath, req.outPath);
  req.onProgress?.({ stage: 'backdrop', percent: 100 });
  const durationMs = Math.floor(frameToMs(frameCount, req.frameRate));
  return ok({
    ...verified.value,
    outputPath: req.outPath,
    frameRate: req.frameRate,
    durationMs,
    size,
  });
}
