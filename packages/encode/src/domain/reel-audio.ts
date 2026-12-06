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
}

/** Inputs in order: the source clip, then the music when present (looped if asked). */
export function reelInputArgs(spec: ReelAudioSpec): string[] {
  const source = ['-i', spec.sourcePath];
  if (spec.music === undefined) return source;
  return [...source, ...musicInputArgs(spec.music.fit), '-i', spec.music.path];
}

/** Builds speech (or silence) plus optional ducked music. Returns the pre-loudness mix label. */
export function reelAudioGraph(graph: FilterGraphBuilder, spec: ReelAudioSpec): string {
  const { plan, music } = spec;
  const sourceInput = spec.sourceInput ?? 0;
  const speech = spec.sourceHasAudio
    ? buildSpeechChain(graph, {
        input: `${String(sourceInput)}:a:0`,
        spans: plan.spans,
        sampleRate: SAMPLE_RATE,
      })
    : buildSilence(graph, { sampleCount: plan.sampleCount, sampleRate: SAMPLE_RATE });
  if (music === undefined) return speech;
  const bed = buildMusicChain(graph, {
    input: `${String(sourceInput + 1)}:a:0`,
    sampleCount: plan.sampleCount,
    sampleRate: SAMPLE_RATE,
    gainDb: music.gainDb,
    fadeOutMs: music.fadeOutMs,
  });
  const duck = music.duckDb === undefined ? undefined : duckParams({ duckDb: music.duckDb });
  return buildMix(
    graph,
    duck === undefined ? { speech, music: bed } : { speech, music: bed, duck },
  );
}
