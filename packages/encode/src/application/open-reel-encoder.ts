import {
  err,
  ok,
  type Analysis,
  type Canvas,
  type CanvasSize,
  type EngineError,
  type FrameRate,
  type Result,
  type Sfx,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import { reelSize } from '../domain/canvas.js';
import { reelEncoderCommand } from '../domain/frame-mode.js';
import { frameSpans } from '../domain/frame-spans.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import type { ReelAudioSpec, ReelMusic, VoiceSpec } from '../domain/reel-audio.js';
import { linkedAbort } from './frame-stream.js';
import type { OutputWarning } from '../domain/output-qa.js';
import { levelVoice } from './level-voice.js';
import type { SfxLevels } from '../domain/sfx-levels.js';
import { levelSounds } from './level-sounds.js';
import { measureLoudness } from './measure-loudness.js';
import { frameRateOf } from './open-source-frames.js';
import { checkSpace, nothingKept, type EncoderDeps, type ProgressFn } from './output-checks.js';
import { prepareSounds, type AudioWarning } from './reel-assets.js';
import { createReelSink, type FrameSink, type SinkSetup } from './reel-sink.js';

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
  /** Output aspect (default 9:16): render must write RGBA frames of `canvasSize(canvas)`. */
  readonly canvas?: Canvas;
  /** The plan's `audio.sfx` (source times). Unknown, missing or cut sounds are warnings. */
  readonly sfx?: readonly Sfx[];
  /** Voice clean-up and censored words, applied to the cut speech before the mix. */
  readonly voice?: VoiceSpec;
  /** Sound effects' steps under the voice by role (default ui −14, whoosh −12, impact −8 dB). */
  readonly sfxLevels?: Partial<SfxLevels>;
  readonly onProgress?: ProgressFn;
  /**
   * Each sound effect left out (before the sink is returned), then on close each output QA
   * finding (black, frozen, silent, barred, cut in sound).
   */
  readonly onWarning?: (warning: AudioWarning | OutputWarning) => void;
  /** Output ranges where the plan holds a full-screen card or picture: not a frozen picture. */
  readonly heldRanges?: readonly TimeRange[];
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
    ...(req.voice === undefined ? {} : { voice: req.voice }),
  };
}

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
  const { sounds, warnings } = prepareSounds(deps.assets, { ...req, plan, rate: rate.value });
  for (const warning of warnings) req.onWarning?.(warning);
  const spec = { ...audioSpec(req, plan), ...(sounds.length === 0 ? {} : { sounds }) };
  req.onProgress?.({ stage: 'loudness', percent: 0 });
  const leveled = await levelVoice(deps, spec, req.signal);
  if (!leveled.ok) return leveled;
  const audio = await levelSounds(deps, { ...req, audio: leveled.value });
  const loudness = await measureLoudness(deps, audio, req.signal);
  if (!loudness.ok) return loudness;
  const size = reelSize(req.canvas);
  return ok(startEncoder(deps, req, { audio, rate: rate.value, size, loudness: loudness.value }));
}
