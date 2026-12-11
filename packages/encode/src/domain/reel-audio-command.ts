import { aacArgs, type AudioEncoderId } from './encoder-args.js';
import { filter, FilterGraphBuilder } from './filter-graph.js';
import { loudnormPass2, type LoudnormMeasurement } from './loudnorm.js';
import { reelAudioGraph, reelInputArgs, type ReelAudioSpec } from './reel-audio.js';

/**
 * Fragmented MP4 cut into ~1 s fragments (audio has no keyframes to cut at), so the Studio
 * can append it to a MediaSource buffer while it plays.
 */
export const AUDIO_MP4_ARGS: readonly string[] = [
  ...['-movflags', 'empty_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'mp4'],
];

export interface ReelAudioCommandSpec {
  /** The clip is input 0 here (no video pipe in front of it). */
  readonly audio: ReelAudioSpec;
  readonly loudness: LoudnormMeasurement;
  readonly encoder: AudioEncoderId;
  readonly partPath: string;
}

/**
 * The reel's audio alone: the same mix and loudness pass 2 as reelEncoderCommand, with no
 * video, as AAC in a fragmented MP4 at `partPath` (the draft preview's audio master).
 */
export function reelAudioCommand(spec: ReelAudioCommandSpec): string[] {
  const graph = new FilterGraphBuilder();
  const mix = reelAudioGraph(graph, spec.audio);
  const normalise = loudnormPass2(spec.loudness);
  graph.chain({
    inputs: [mix],
    filters: normalise.length > 0 ? normalise : [filter('anull')],
    outputs: ['reel_audio'],
  });
  return [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y'],
    ...reelInputArgs(spec.audio),
    ...['-filter_complex', graph.build(), '-map', '[reel_audio]', '-vn'],
    ...aacArgs(spec.encoder),
    ...AUDIO_MP4_ARGS,
    spec.partPath,
  ];
}
