import type { EngineError, Result } from '@reelsmith/schema';
import { FilterGraphBuilder } from '../domain/filter-graph.js';
import { loudnormPass1, parseLoudnorm, type LoudnormMeasurement } from '../domain/loudnorm.js';
import {
  reelAudioGraph,
  reelInputArgs,
  voiceTrack,
  type ReelAudioSpec,
} from '../domain/reel-audio.js';
import { runTool, type ToolDeps } from './run-tool.js';

/**
 * Loudness pass 1: renders only the reel's audio (cuts, fades, music, ducking) through
 * loudnorm in measure mode and discards it. Audio-only, so it takes ~2 s for a minute.
 */
export function measureLoudness(
  deps: ToolDeps,
  spec: ReelAudioSpec,
  signal?: AbortSignal,
): Promise<Result<LoudnormMeasurement, EngineError>> {
  return measure(deps, { spec, part: 'mix', ...(signal === undefined ? {} : { signal }) });
}

/** Loudness of the voice alone (cut speech after any clean-up), without music or sounds. */
export function measureVoice(
  deps: ToolDeps,
  spec: ReelAudioSpec,
  signal?: AbortSignal,
): Promise<Result<LoudnormMeasurement, EngineError>> {
  return measure(deps, { spec, part: 'voice', ...(signal === undefined ? {} : { signal }) });
}

async function measure(
  deps: ToolDeps,
  run: { spec: ReelAudioSpec; part: 'mix' | 'voice'; signal?: AbortSignal },
): Promise<Result<LoudnormMeasurement, EngineError>> {
  const { spec, signal } = run;
  const graph = new FilterGraphBuilder();
  const mix = run.part === 'mix' ? reelAudioGraph(graph, spec) : voiceTrack(graph, spec);
  graph.chain({ inputs: [mix], filters: [loudnormPass1()], outputs: ['measured'] });
  const args = [
    ...['-hide_banner', '-nostdin', '-nostats', '-v', 'info'],
    ...reelInputArgs(spec),
    ...['-filter_complex', graph.build(), '-map', '[measured]', '-f', 'null', '-'],
  ];
  const options = signal === undefined ? {} : { signal };
  const result = await runTool(deps, { tool: 'ffmpeg', args, options });
  return result.ok ? parseLoudnorm(result.value.stderrTail) : result;
}
