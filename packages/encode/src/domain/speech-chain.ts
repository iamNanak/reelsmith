import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import type { FrameSpan } from './frame-spans.js';

export interface SpeechChainSpec {
  /** Pad label of the source audio, e.g. `0:a:0`. */
  readonly input: string;
  readonly spans: readonly FrameSpan[];
  readonly sampleRate: number;
  /** Fade length on each side of a join. Default 10 ms: long enough to stop a click, too short to hear. */
  readonly fadeMs?: number;
}

const DEFAULT_FADE_MS = 10;

function normalise(sampleRate: number): Filter[] {
  return [
    filter('aresample', [sampleRate]),
    filter('aformat', { sample_fmts: 'fltp', channel_layouts: 'stereo' }),
  ];
}

interface SpanFades {
  readonly fadeIn: boolean;
  readonly fadeOut: boolean;
  readonly fadeSamples: number;
}

/**
 * atrim by exact sample, restart timestamps, pad with silence to the span's exact length,
 * and fade the edges that meet another span. The pad matters when the source audio ends
 * before the kept frames do (a `-c copy` cut often leaves it a few ms short): atrim then
 * stops early, and without the pad the reel's audio would end before its video. A span
 * wholly past the audio's end comes out as pure silence. EBU R128 gating ignores silence,
 * so loudness is unchanged.
 */
function spanFilters(span: FrameSpan, fades: SpanFades): Filter[] {
  const fade = Math.min(fades.fadeSamples, Math.floor(span.sampleCount / 2));
  const filters = [
    filter('atrim', {
      start_sample: span.sourceStartSample,
      end_sample: span.sourceStartSample + span.sampleCount,
    }),
    filter('asetpts', ['PTS-STARTPTS']),
    filter('apad', { whole_len: span.sampleCount }),
  ];
  if (fades.fadeIn && fade > 0) {
    filters.push(filter('afade', { t: 'in', start_sample: 0, nb_samples: fade }));
  }
  if (fades.fadeOut && fade > 0) {
    const start = span.sampleCount - fade;
    filters.push(filter('afade', { t: 'out', start_sample: start, nb_samples: fade }));
  }
  return filters;
}

/**
 * Cuts the source audio on the same frame boundaries as the video and joins the kept
 * spans. Returns the output pad label (48 kHz stereo float).
 */
export function buildSpeechChain(graph: FilterGraphBuilder, spec: SpeechChainSpec): string {
  const { spans, sampleRate } = spec;
  const [first] = spans;
  if (first === undefined) throw new Error('speech chain needs at least one span');
  const fadeSamples = Math.round(((spec.fadeMs ?? DEFAULT_FADE_MS) * sampleRate) / 1000);
  if (spans.length === 1) {
    const out = graph.label('speech');
    const noFades = { fadeIn: false, fadeOut: false, fadeSamples };
    const filters = [...normalise(sampleRate), ...spanFilters(first, noFades)];
    graph.chain({ inputs: [spec.input], filters, outputs: [out] });
    return out;
  }
  const branches = spans.map(() => graph.label('sp'));
  graph.chain({
    inputs: [spec.input],
    filters: [...normalise(sampleRate), filter('asplit', [spans.length])],
    outputs: branches,
  });
  const cuts = spans.map((span, i) => {
    const cut = graph.label('cut');
    const fades = { fadeIn: i > 0, fadeOut: i < spans.length - 1, fadeSamples };
    graph.chain({ inputs: [branches[i] ?? ''], filters: spanFilters(span, fades), outputs: [cut] });
    return cut;
  });
  const out = graph.label('speech');
  graph.chain({ inputs: cuts, filters: [concatAudio(spans.length)], outputs: [out] });
  return out;
}

function concatAudio(count: number): Filter {
  return filter('concat', { n: count, v: 0, a: 1 });
}

/** Exactly `sampleCount` samples of stereo silence, for clips without audio. */
export function buildSilence(
  graph: FilterGraphBuilder,
  spec: { readonly sampleCount: number; readonly sampleRate: number },
): string {
  const out = graph.label('silence');
  graph.chain({
    filters: [
      filter('anullsrc', { r: spec.sampleRate, cl: 'stereo' }),
      filter('atrim', { end_sample: spec.sampleCount }),
      filter('aformat', { sample_fmts: 'fltp' }),
    ],
    outputs: [out],
  });
  return out;
}
