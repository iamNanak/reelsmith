import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import { mixSounds } from './sfx-chain.js';

export type MusicFit = 'loop' | 'trim';

export interface MusicChainSpec {
  readonly input: string;
  /** Reel length in samples; the music is made exactly this long. */
  readonly sampleCount: number;
  readonly sampleRate: number;
  readonly gainDb: number;
  readonly fadeOutMs: number;
}

/** Input options for the music file. A looped input is endless; the chain trims it. */
export function musicInputArgs(fit: MusicFit): string[] {
  return fit === 'loop' ? ['-stream_loop', '-1'] : [];
}

/**
 * Music bed: 48 kHz stereo, padded with silence (short `trim` tracks) and trimmed to the
 * reel, at its gain, with a fade-out at the end.
 */
export function buildMusicChain(graph: FilterGraphBuilder, spec: MusicChainSpec): string {
  const fade = Math.min(spec.sampleCount, Math.round((spec.fadeOutMs * spec.sampleRate) / 1000));
  const filters: Filter[] = [
    filter('aresample', [spec.sampleRate]),
    filter('aformat', { sample_fmts: 'fltp', channel_layouts: 'stereo' }),
    filter('apad'),
    filter('atrim', { end_sample: spec.sampleCount }),
    filter('asetpts', ['PTS-STARTPTS']),
    filter('volume', { volume: `${String(spec.gainDb)}dB` }),
  ];
  if (fade > 0) {
    const start = spec.sampleCount - fade;
    filters.push(filter('afade', { t: 'out', start_sample: start, nb_samples: fade }));
  }
  const out = graph.label('music');
  graph.chain({ inputs: [spec.input], filters, outputs: [out] });
  return out;
}

/** Options for FFmpeg's sidechaincompress, which lowers the music while speech plays. */
export interface DuckParams {
  /** Linear sidechain level where ducking starts. */
  readonly threshold: number;
  readonly ratio: number;
  readonly attack: number;
  readonly release: number;
  readonly makeup: number;
}

/** Ducking starts this far below the speech level, so all of a speech phrase triggers it. */
const THRESHOLD_BELOW_SPEECH_DB = 20;
/** Typical RMS level of phone dialogue before loudness normalisation. */
const DEFAULT_SPEECH_LEVEL_DB = -20;
const MAX_RATIO = 20;

/**
 * A compressor lowers its input by (level over threshold) × (1 − 1/ratio) dB. With the
 * threshold 20 dB under speech, ratio = 20 / (20 − duckDb) lowers music by exactly duckDb
 * while speech plays (12 dB → ratio 2.5). Attack 20 ms / release 400 ms avoids pumping.
 */
export function duckParams(spec: {
  readonly duckDb: number;
  readonly speechLevelDb?: number;
}): DuckParams {
  const speechLevelDb = spec.speechLevelDb ?? DEFAULT_SPEECH_LEVEL_DB;
  const over = THRESHOLD_BELOW_SPEECH_DB;
  const headroom = over - spec.duckDb;
  const ratio = headroom <= over / MAX_RATIO ? MAX_RATIO : over / headroom;
  return {
    threshold: 10 ** ((speechLevelDb - over) / 20),
    ratio,
    attack: 20,
    release: 400,
    makeup: 1,
  };
}

export interface MixSpec {
  readonly speech: string;
  readonly music?: string;
  /** Omit when the clip has no speech (silence or music only): nothing to duck under. */
  readonly duck?: DuckParams;
  /** Full-length sound-effect tracks (see buildSoundChain), summed on top of the bed. */
  readonly sounds?: readonly string[];
}

const amix = filter('amix', { inputs: 2, duration: 'first', normalize: 0 });

/**
 * Speech plus optional music, ducked under speech, plus optional sound effects on top
 * (effects do not duck the music). Returns the mixed pad label.
 */
export function buildMix(graph: FilterGraphBuilder, spec: MixSpec): string {
  return mixSounds(graph, buildBed(graph, spec), spec.sounds ?? []);
}

function buildBed(graph: FilterGraphBuilder, spec: MixSpec): string {
  if (spec.music === undefined) return spec.speech;
  if (spec.duck === undefined) {
    const out = graph.label('mix');
    graph.chain({ inputs: [spec.speech, spec.music], filters: [amix], outputs: [out] });
    return out;
  }
  const [speech, sidechain, ducked] = [graph.label('sp'), graph.label('sc'), graph.label('duck')];
  graph.chain({
    inputs: [spec.speech],
    filters: [filter('asplit', [2])],
    outputs: [speech, sidechain],
  });
  graph.chain({
    inputs: [spec.music, sidechain],
    filters: [filter('sidechaincompress', { ...spec.duck })],
    outputs: [ducked],
  });
  const out = graph.label('mix');
  graph.chain({ inputs: [speech, ducked], filters: [amix], outputs: [out] });
  return out;
}
