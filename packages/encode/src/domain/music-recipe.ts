import { filter, FilterGraphBuilder, type Filter } from './filter-graph.js';
import type { LoudnormMeasurement } from './loudnorm.js';
import type { MusicProcessing, MusicTrack } from './music-catalog.js';

/**
 * The deterministic recipe that turns a downloaded original into the processed track:
 * decode → 48 kHz stereo → loop when asked → exact section (by sample) → fades → one fixed
 * gain → 16-bit FLAC with no metadata. Pass 1 measures the section; pass 2 applies the gain.
 * FLAC because ffmpeg's own encoder is in every build (LGPL included) and it is lossless.
 */

const BASE_ARGS = ['-hide_banner', '-nostdin', '-nostats', '-v', 'info'];

/** Input options: a short loop file is read `repeat` times end to end. */
function inputArgs(track: MusicTrack, inputPath: string): string[] {
  const loop = track.cut.repeat > 1 ? ['-stream_loop', String(track.cut.repeat - 1)] : [];
  return [...loop, '-i', inputPath, '-map', '0:a:0'];
}

function samples(ms: number, sampleRate: number): number {
  return Math.round((ms * sampleRate) / 1000);
}

/** The section with its fades, before any gain. */
function sectionFilters(track: MusicTrack, processing: MusicProcessing): Filter[] {
  const rate = processing.sampleRate;
  const start = samples(track.cut.startMs, rate);
  const length = samples(track.durationMs, rate);
  const filters: Filter[] = [
    filter('aresample', [rate]),
    filter('aformat', { sample_fmts: 'fltp', channel_layouts: 'stereo' }),
    filter('atrim', { start_sample: start, end_sample: start + length }),
    filter('asetpts', ['PTS-STARTPTS']),
  ];
  if (track.cut.fadeInMs > 0) {
    const fade = samples(track.cut.fadeInMs, rate);
    filters.push(filter('afade', { t: 'in', start_sample: 0, nb_samples: fade }));
  }
  if (track.cut.fadeOutMs > 0) {
    const fade = samples(track.cut.fadeOutMs, rate);
    filters.push(filter('afade', { t: 'out', start_sample: length - fade, nb_samples: fade }));
  }
  return filters;
}

function chain(filters: readonly Filter[]): string {
  return new FilterGraphBuilder().chain({ filters: [...filters] }).build();
}

/** Pass 1: loudness and true peak of the faded section (loudnorm's JSON on stderr). */
export function musicMeasureArgs(req: {
  readonly track: MusicTrack;
  readonly processing: MusicProcessing;
  readonly inputPath: string;
}): string[] {
  const { track, processing } = req;
  const measure = filter('loudnorm', {
    I: processing.loudnessLufs,
    TP: processing.truePeakDb,
    print_format: 'json',
  });
  const graph = chain([...sectionFilters(track, processing), measure]);
  return [...BASE_ARGS, ...inputArgs(track, req.inputPath), '-af', graph, '-f', 'null', '-'];
}

/** Loudness and true peak of a whole file (the processed track), as loudnorm's JSON. */
export function musicLoudnessArgs(path: string, processing: MusicProcessing): string[] {
  const measure = filter('loudnorm', {
    I: processing.loudnessLufs,
    TP: processing.truePeakDb,
    print_format: 'json',
  });
  return [...BASE_ARGS, '-i', path, '-map', '0:a:0', '-af', chain([measure]), '-f', 'null', '-'];
}

/**
 * The one gain (dB, 2 decimals) that brings the section to the target loudness, lowered when
 * that would push the true peak over the ceiling. Quiet tracks with loud peaks end up a little
 * under the target rather than being limited.
 */
export function musicGainDb(measured: LoudnormMeasurement, processing: MusicProcessing): number {
  const toTarget = processing.loudnessLufs - measured.inputI;
  const toCeiling = processing.truePeakDb - measured.inputTp;
  return Math.round(Math.min(toTarget, toCeiling) * 100) / 100;
}

/** Pass 2: the processed file, written as FLAC to `outputPath` (a `.part` name is fine). */
export function musicProcessArgs(req: {
  readonly track: MusicTrack;
  readonly processing: MusicProcessing;
  readonly inputPath: string;
  readonly outputPath: string;
  readonly gainDb: number;
}): string[] {
  const { track, processing } = req;
  const gain = filter('volume', { volume: `${req.gainDb.toFixed(2)}dB` });
  const graph = chain([...sectionFilters(track, processing), gain]);
  return [
    ...BASE_ARGS,
    ...inputArgs(track, req.inputPath),
    ...['-af', graph, '-c:a', processing.codec, '-sample_fmt', 's16'],
    ...['-ar', String(processing.sampleRate), '-ac', String(processing.channels)],
    ...['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact'],
    ...['-f', processing.codec, '-y', req.outputPath],
  ];
}

/** What the processed file measured (ffprobe length, EBU R128 loudness). */
export interface ProcessedFacts {
  readonly durationMs: number;
  readonly integratedLufs: number;
  readonly truePeakDb: number;
}

/**
 * Processed bytes differ between ffmpeg builds, so the file is checked by what it sounds like:
 * its length, its loudness against what the gain aimed at, and its true peak. Returns every
 * problem found (empty when the file is good).
 */
export function checkProcessedMusic(req: {
  readonly track: MusicTrack;
  readonly processing: MusicProcessing;
  /** Loudness the gain aimed at: the measured section plus the gain. */
  readonly expectedLufs: number;
  readonly facts: ProcessedFacts;
}): string[] {
  const { track, processing, facts } = req;
  const problems: string[] = [];
  const lengthOff = Math.abs(facts.durationMs - track.durationMs);
  if (lengthOff > processing.durationToleranceMs) {
    problems.push(`length ${String(facts.durationMs)} ms, expected ${String(track.durationMs)} ms`);
  }
  if (Math.abs(facts.integratedLufs - req.expectedLufs) > processing.loudnessToleranceLu) {
    const expected = req.expectedLufs.toFixed(1);
    problems.push(`loudness ${facts.integratedLufs.toFixed(1)} LUFS, expected ${expected} LUFS`);
  }
  if (facts.truePeakDb > processing.truePeakDb + processing.loudnessToleranceLu) {
    problems.push(
      `true peak ${facts.truePeakDb.toFixed(1)} dBTP is over ${String(processing.truePeakDb)}`,
    );
  }
  return problems;
}
