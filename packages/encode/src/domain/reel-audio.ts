import type { TimeRange } from '@reelsmith/schema';
import { censorFilter, censorOutputSpans, type CensorMode } from './censor-chain.js';
import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import {
  buildMix,
  buildMusicChain,
  duckParams,
  musicInputArgs,
  type MusicFit,
} from './music-chain.js';
import { SAMPLE_RATE } from './rational.js';
import { buildSoundChain, type PlacedSound } from './sfx-chain.js';
import { buildSilence, buildSpeechChain } from './speech-chain.js';
import { enhanceFilters, type EnhanceStrength } from './voice-chain.js';

/** What to do to the speech itself before it meets music and sounds. */
export interface VoiceSpec {
  /** Voice clean-up; absent means off. */
  readonly enhance?: EnhanceStrength;
  /**
   * Gain after the clean-up that gives the voice back its own loudness (measured by
   * `levelVoice`), so the speech-to-music balance and the ducking stay as without it.
   */
  readonly makeupDb?: number;
  /** Words to hide, as SOURCE time ranges (from the transcript). */
  readonly censor?: { readonly mode: CensorMode; readonly ranges: readonly TimeRange[] };
}

/** Taken off each side of a hidden word too, so its soft onset and tail go with it. */
const CENSOR_PAD_MS = 30;

export interface ReelMusic {
  /** Absolute path to the track (resolved from the plan's trackId by the caller). */
  readonly path: string;
  readonly fit: MusicFit;
  readonly gainDb: number;
  readonly fadeOutMs: number;
  /** Set only when the clip has speech to duck under. */
  readonly duckDb?: number;
}

/** Everything needed to build the reel's audio: the same for loudness pass 1 and pass 2. */
export interface ReelAudioSpec {
  readonly sourcePath: string;
  readonly sourceHasAudio: boolean;
  readonly plan: FrameSpanPlan;
  readonly music?: ReelMusic;
  /**
   * ffmpeg input number of the source clip (default 0). Frame mode puts the stdin video
   * pipe first, so the clip is input 1 there. Music is always the next input.
   */
  readonly sourceInput?: number;
  /** Sound effects already placed on the output; each is one more input after the music. */
  readonly sounds?: readonly PlacedSound[];
  readonly voice?: VoiceSpec;
}

/** Inputs in order: the source clip, the music when present (looped if asked), then each sound. */
export function reelInputArgs(spec: ReelAudioSpec): string[] {
  const source = ['-i', spec.sourcePath];
  const music =
    spec.music === undefined ? [] : [...musicInputArgs(spec.music.fit), '-i', spec.music.path];
  const sounds = (spec.sounds ?? []).flatMap((sound) => ['-i', sound.path]);
  return [...source, ...music, ...sounds];
}

function speechOrSilence(graph: FilterGraphBuilder, spec: ReelAudioSpec): string {
  const { plan } = spec;
  return spec.sourceHasAudio
    ? buildSpeechChain(graph, {
        input: `${String(spec.sourceInput ?? 0)}:a:0`,
        spans: plan.spans,
        sampleRate: SAMPLE_RATE,
      })
    : buildSilence(graph, { sampleCount: plan.sampleCount, sampleRate: SAMPLE_RATE });
}

function voiceFilters(spec: ReelAudioSpec): Filter[] {
  const { voice } = spec;
  if (voice === undefined || !spec.sourceHasAudio) return [];
  const enhance = voice.enhance === undefined ? [] : enhanceFilters(voice.enhance);
  const makeup =
    voice.enhance === undefined || voice.makeupDb === undefined || voice.makeupDb === 0
      ? []
      : [filter('volume', { volume: `${String(voice.makeupDb)}dB` })];
  const spans =
    voice.censor === undefined
      ? []
      : censorOutputSpans(spec.plan, voice.censor.ranges, { padMs: CENSOR_PAD_MS });
  const censor =
    voice.censor === undefined || spans.length === 0
      ? []
      : [censorFilter({ mode: voice.censor.mode, spans })];
  return [...enhance, ...makeup, ...censor];
}

/** The cut speech, cleaned and censored when asked: the voice the mix and the ducking hear. */
export function voiceTrack(graph: FilterGraphBuilder, spec: ReelAudioSpec): string {
  const speech = speechOrSilence(graph, spec);
  const filters = voiceFilters(spec);
  if (filters.length === 0) return speech;
  const out = graph.label('voice');
  graph.chain({ inputs: [speech], filters, outputs: [out] });
  return out;
}

function musicBed(graph: FilterGraphBuilder, spec: ReelAudioSpec, music: ReelMusic) {
  const bed = buildMusicChain(graph, {
    input: `${String((spec.sourceInput ?? 0) + 1)}:a:0`,
    sampleCount: spec.plan.sampleCount,
    sampleRate: SAMPLE_RATE,
    gainDb: music.gainDb,
    fadeOutMs: music.fadeOutMs,
  });
  return music.duckDb === undefined
    ? { music: bed }
    : { music: bed, duck: duckParams({ duckDb: music.duckDb }) };
}

function soundTracks(graph: FilterGraphBuilder, spec: ReelAudioSpec): string[] {
  const first = (spec.sourceInput ?? 0) + (spec.music === undefined ? 1 : 2);
  return (spec.sounds ?? []).map((sound, k) =>
    buildSoundChain(graph, {
      input: `${String(first + k)}:a:0`,
      sound,
      sampleCount: spec.plan.sampleCount,
      sampleRate: SAMPLE_RATE,
    }),
  );
}

/**
 * Builds speech (or silence), optional ducked music and optional sound effects. Returns the
 * pre-loudness mix label.
 */
export function reelAudioGraph(graph: FilterGraphBuilder, spec: ReelAudioSpec): string {
  const speech = voiceTrack(graph, spec);
  const bed = spec.music === undefined ? {} : musicBed(graph, spec, spec.music);
  const sounds = soundTracks(graph, spec);
  return buildMix(graph, { speech, ...bed, ...(sounds.length === 0 ? {} : { sounds }) });
}
