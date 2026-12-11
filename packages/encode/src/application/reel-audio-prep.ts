import {
  err,
  ok,
  type Analysis,
  type Canvas,
  type EngineError,
  type FrameRate,
  type Result,
  type Sfx,
  type TimeRange,
  type Timeline,
} from '@reelsmith/schema';
import { frameSpans } from '../domain/frame-spans.js';
import type { LoudnormMeasurement } from '../domain/loudnorm.js';
import type { OutputWarning } from '../domain/output-qa.js';
import { SAMPLE_RATE } from '../domain/rational.js';
import type { ReelAudioSpec, ReelMusic, VoiceSpec } from '../domain/reel-audio.js';
import type { SfxLevels } from '../domain/sfx-levels.js';
import { levelSounds } from './level-sounds.js';
import { levelVoice } from './level-voice.js';
import { measureLoudness } from './measure-loudness.js';
import { frameRateOf } from './open-source-frames.js';
import { nothingKept, type EncoderDeps, type ProgressFn } from './output-checks.js';
import { prepareSounds, type AudioWarning } from './reel-assets.js';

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

/** What the reel's audio needs: the reel request without the picture-only fields. */
export type ReelAudioRequest = Omit<ReelEncoderRequest, 'canvas' | 'heldRanges'>;

/** The reel's levelled mix, its frame rate and loudness pass 1. */
export interface PreparedAudio {
  readonly audio: ReelAudioSpec;
  readonly rate: FrameRate;
  readonly loudness: LoudnormMeasurement;
}

function audioSpec(req: ReelAudioRequest, plan: ReelAudioSpec['plan']): ReelAudioSpec {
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

/**
 * The reel's audio up to loudness pass 1: cut plan, sound effects placed (left-out ones go
 * to onWarning), voice levelled, sounds levelled under it, the final mix measured. Shared
 * by the reel encoder and the draft preview's audio master, so both hear the same mix.
 */
export async function prepareReelAudio(
  deps: EncoderDeps,
  req: ReelAudioRequest,
): Promise<Result<PreparedAudio, EngineError>> {
  const rate = frameRateOf(req.analysis);
  if (!rate.ok) return rate;
  const plan = frameSpans(req.timeline.segments, { rate: rate.value, sampleRate: SAMPLE_RATE });
  if (plan.frameCount === 0) return err(nothingKept());
  const { sounds, warnings } = prepareSounds(deps.assets, { ...req, plan, rate: rate.value });
  for (const warning of warnings) req.onWarning?.(warning);
  const spec = { ...audioSpec(req, plan), ...(sounds.length === 0 ? {} : { sounds }) };
  req.onProgress?.({ stage: 'loudness', percent: 0 });
  const leveled = await levelVoice(deps, spec, req.signal);
  if (!leveled.ok) return leveled;
  const audio = await levelSounds(deps, { ...req, audio: leveled.value });
  const loudness = await measureLoudness(deps, audio, req.signal);
  if (!loudness.ok) return loudness;
  return ok({ audio, rate: rate.value, loudness: loudness.value });
}
