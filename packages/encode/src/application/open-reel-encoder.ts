import {
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
  type Timeline,
} from '@reelsmith/schema';
import { reelEncoderCommand } from '../domain/frame-mode.js';
import { frameSpans } from '../domain/frame-spans.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import type { ReelAudioSpec, ReelMusic } from '../domain/reel-audio.js';
import { linkedAbort } from './frame-stream.js';
import { measureLoudness } from './measure-loudness.js';
import { frameRateOf } from './open-source-frames.js';
import { checkSpace, nothingKept, type ProgressFn, type ReelDeps } from './output-checks.js';
import { createReelSink, type FrameSink } from './reel-sink.js';

export interface ReelEncoderRequest {
  readonly analysis: Analysis;
  readonly timeline: Timeline;
  /** Final path. The caller picks a free name (never overwrite); `.part` is added here. */
  readonly outPath: string;
  /**
   * Music already resolved to a file. (0003 passes plan + musicDir; resolving trackId to a
   * path needs a MusicLibrary that does not exist yet, so mcp resolves it for now.)
   */
  readonly music?: ReelMusic;
  readonly onProgress?: ProgressFn;
  readonly signal?: AbortSignal;
}

function audioSpec(req: ReelEncoderRequest, plan: ReelAudioSpec['plan']): ReelAudioSpec {
  const { media, speech } = req.analysis;
  // Ducking needs speech to duck under; for silence or music-only clips, mix flat.
  const music =
    req.music === undefined || speech.length > 0
      ? req.music
      : {
          path: req.music.path,
          fit: req.music.fit,
          gainDb: req.music.gainDb,
          fadeOutMs: req.music.fadeOutMs,
        };
  return {
    sourcePath: media.path,
    sourceHasAudio: media.hasAudio,
    plan,
    ...(music === undefined ? {} : { music }),
  };
}

/**
 * Frame mode: render writes finished 1080×1920 RGBA frames; this encodes them with the
 * clip's cut audio (two-pass loudness) into `<outPath>.part`, and on close verifies and
 * renames it. Loudness pass 1 runs before the sink is returned.
 */
export async function openReelEncoder(
  deps: ReelDeps,
  req: ReelEncoderRequest,
): Promise<Result<FrameSink, EngineError>> {
  const rate = frameRateOf(req.analysis);
  if (!rate.ok) return rate;
  const plan = frameSpans(req.timeline.segments, { rate: rate.value, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const space = await checkSpace(deps.fs, { outPath: req.outPath, frameRate: rate.value }, plan);
  if (space !== undefined) return err(space);
  const audio = audioSpec(req, plan);
  req.onProgress?.({ stage: 'loudness', percent: 0 });
  const loudness = await measureLoudness(deps, audio, req.signal);
  if (!loudness.ok) return loudness;
  const partPath = `${req.outPath}.part`;
  const args = reelEncoderCommand({
    audio: { ...audio, sourceInput: 1 },
    rate: rate.value,
    loudness: loudness.value,
    partPath,
  });
  const stop = linkedAbort(req.signal);
  const running = deps.runner.spawn(
    { file: deps.ffmpegPath, args },
    { signal: stop.signal, stdin: 'pipe' },
  );
  return ok(
    createReelSink(deps, {
      running,
      stop,
      frameCount: plan.frameCount,
      frameRate: rate.value,
      partPath,
      outPath: req.outPath,
      ...(req.onProgress === undefined ? {} : { onProgress: req.onProgress }),
    }),
  );
}
