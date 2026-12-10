import { toOutputMs, type Timeline } from '@reelsmith/schema';
import { filter, type FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpanPlan, MediaGrid } from './frame-spans.js';
import { frameToMs, frameToSample } from './rational.js';

/** What the index says about a sound, so its level can be set against the voice. */
export interface SoundLevelFacts {
  readonly category: string;
  readonly mixPeakDb: number;
  readonly activeLufs: number;
}

/** A plan sound effect with its file found: `atMs` is still SOURCE time. */
export interface ResolvedSound {
  readonly id: string;
  readonly path: string;
  readonly atMs: number;
  readonly gainDb: number;
  /** Absent for an index without peaks: `gainDb` then plays as written. */
  readonly level?: SoundLevelFacts;
}

/** A sound effect placed on the OUTPUT: it starts at `startSample` of the reel's audio. */
export interface PlacedSound {
  readonly id: string;
  readonly path: string;
  readonly startSample: number;
  readonly gainDb: number;
  readonly level?: SoundLevelFacts;
  /** The SOURCE moment it starts at, where the voice is measured; absent in older callers. */
  readonly sourceMs?: number;
}

export interface SoundPlacement {
  readonly placed: readonly PlacedSound[];
  /** Ids of sounds that start inside a cut (or after the reel ends): they never play. */
  readonly cut: readonly string[];
}

/**
 * Output sample of a source time, through the frame-snapped spans that the speech audio and
 * the video use, so a sound lands on exactly the frame it was written against.
 */
function spanSample(plan: FrameSpanPlan, sourceMs: number, grid: MediaGrid): number | undefined {
  for (const span of plan.spans) {
    const startMs = frameToMs(span.startFrame, grid.rate);
    if (sourceMs >= startMs && sourceMs < frameToMs(span.endFrame, grid.rate)) {
      const offset = Math.round(((sourceMs - startMs) * grid.sampleRate) / 1000);
      return frameToSample(span.outputStartFrame, grid.rate, grid.sampleRate) + offset;
    }
  }
  return undefined;
}

/**
 * Maps each sound from source to output time. Schema's `toOutputMs` decides whether the
 * moment survives the cuts (undefined → dropped); the frame spans give the exact sample,
 * falling back to the `toOutputMs` time at a segment's very edge.
 */
export function placeSounds(input: {
  readonly sounds: readonly ResolvedSound[];
  readonly timeline: Timeline;
  readonly plan: FrameSpanPlan;
  readonly grid: MediaGrid;
}): SoundPlacement {
  const { plan, grid } = input;
  const placed: PlacedSound[] = [];
  const cut: string[] = [];
  for (const sound of input.sounds) {
    const outputMs = toOutputMs(input.timeline, sound.atMs);
    const startSample =
      outputMs === undefined
        ? undefined
        : (spanSample(plan, sound.atMs, grid) ?? Math.round((outputMs * grid.sampleRate) / 1000));
    if (startSample === undefined || startSample >= plan.sampleCount) {
      cut.push(sound.id);
      continue;
    }
    const { id, path, gainDb, level } = sound;
    const at = { startSample, gainDb, sourceMs: sound.atMs };
    placed.push({ id, path, ...at, ...(level === undefined ? {} : { level }) });
  }
  return { placed, cut };
}

export interface SoundChainSpec {
  /** Pad of the sound's ffmpeg input, e.g. `2:a:0`. */
  readonly input: string;
  readonly sound: PlacedSound;
  /** Reel length in samples; every sound track is made exactly this long. */
  readonly sampleCount: number;
  readonly sampleRate: number;
}

/**
 * One sound effect as a full-length track: 48 kHz stereo, at its gain, delayed to its start
 * sample, padded with silence and trimmed to the reel. Returns the pad label.
 */
export function buildSoundChain(graph: FilterGraphBuilder, spec: SoundChainSpec): string {
  const out = graph.label('sfx');
  graph.chain({
    inputs: [spec.input],
    filters: [
      filter('aresample', [spec.sampleRate]),
      filter('aformat', { sample_fmts: 'fltp', channel_layouts: 'stereo' }),
      filter('asetpts', ['PTS-STARTPTS']),
      filter('volume', { volume: `${String(spec.sound.gainDb)}dB` }),
      filter('adelay', { delays: `${String(spec.sound.startSample)}S`, all: 1 }),
      filter('apad'),
      filter('atrim', { end_sample: spec.sampleCount }),
    ],
    outputs: [out],
  });
  return out;
}

/**
 * Adds the sound tracks on top of the speech/music mix (after ducking, so effects never
 * duck the music). Plain sum: the loudness passes run on this final mix.
 */
export function mixSounds(
  graph: FilterGraphBuilder,
  bed: string,
  sounds: readonly string[],
): string {
  if (sounds.length === 0) return bed;
  const out = graph.label('mixfx');
  graph.chain({
    inputs: [bed, ...sounds],
    filters: [filter('amix', { inputs: sounds.length + 1, duration: 'first', normalize: 0 })],
    outputs: [out],
  });
  return out;
}
