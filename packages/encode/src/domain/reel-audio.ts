import type { FilterGraphBuilder } from './filter-graph.js';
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
  const speech = speechOrSilence(graph, spec);
  const bed = spec.music === undefined ? {} : musicBed(graph, spec, spec.music);
  const sounds = soundTracks(graph, spec);
  return buildMix(graph, { speech, ...bed, ...(sounds.length === 0 ? {} : { sounds }) });
}
