import type { Band } from './bar-detect.js';
import type { CanvasSize } from '@reelsmith/schema';
import { CHUNK_SAMPLES, type CutEdge } from './output-qa-command.js';
import { frozenStretches } from './output-qa-frozen.js';
import type { ChunkPeak, QaLog, Stretch } from './output-qa-log.js';

/**
 * Turns what the output QA pass measured into render warnings. Pure. Every warning is advice
 * for the agent's review: the reel is already written and stays as it is.
 */
export type OutputWarningCode =
  | 'OUTPUT_BLACK_LEAD'
  | 'OUTPUT_BLACK'
  | 'OUTPUT_FROZEN'
  | 'OUTPUT_SILENCE'
  | 'OUTPUT_LETTERBOX'
  | 'CUT_IN_SOUND';

export interface OutputWarning {
  readonly code: OutputWarningCode;
  readonly message: string;
}

/** Black from (about) the first frame for at least this long is a black lead-in. */
const BLACK_LEAD_MIN_MS = 80;
/** A black stretch that starts within this of 0 counts as the lead-in. */
const LEAD_START_MS = 50;
/** Black this long mid-reel; at the very end a short fade out is a choice, so longer there. */
const BLACK_MIN_MS = 250;
const BLACK_TAIL_MIN_MS = 1000;
/** A frozen picture counts when at least this much of it has sound under it. */
const FROZEN_MIN_MS = 1000;
/** A cut edge is in sound when its peak is within REL_DB of the source's peak... */
const EDGE_REL_DB = 24;
/** ...and never when it is quieter than this (room tone in a very loud clip). */
const EDGE_FLOOR_DB = -45;
/** Times listed in one warning; the rest are counted. */
const MAX_TIMES = 4;

export interface QaContext {
  readonly durationMs: number;
  /** The reel should have sound (source audio or music): only then is silence reported. */
  readonly expectSound: boolean;
  readonly edges: readonly CutEdge[];
  readonly size: CanvasSize;
  /** The bars found in the reel's own frames (bar-detect), if any. */
  readonly band?: Band;
  /** Output ranges where the plan holds a full-screen card or picture: a still there is meant. */
  readonly held?: readonly Stretch[];
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const length = (s: Stretch): number => s.endMs - s.startMs;

function timeList(times: readonly number[]): string {
  const shown = times.slice(0, MAX_TIMES).map(seconds);
  const more = times.length - MAX_TIMES;
  if (more > 0) return `${shown.join(', ')} and ${String(more)} more`;
  const last = shown.pop() ?? '';
  return shown.length === 0 ? last : `${shown.join(', ')} and ${last}`;
}

function overlap(a: Stretch, b: Stretch): number {
  return Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));
}

function blackWarnings(black: readonly Stretch[], durationMs: number): OutputWarning[] {
  const lead = black.find((s) => s.startMs <= LEAD_START_MS && length(s) >= BLACK_LEAD_MIN_MS);
  const isTail = (s: Stretch): boolean => s.endMs >= durationMs - LEAD_START_MS;
  const mid = black.filter(
    (s) => s !== lead && length(s) >= (isTail(s) ? BLACK_TAIL_MIN_MS : BLACK_MIN_MS),
  );
  const out: OutputWarning[] = [];
  if (lead !== undefined) {
    out.push({
      code: 'OUTPUT_BLACK_LEAD',
      message: `The reel opens on ${seconds(length(lead))} of black: viewers scroll past a black first frame. Start the first cut later or check the opening visual.`,
    });
  }
  if (mid.length > 0) {
    out.push({
      code: 'OUTPUT_BLACK',
      message: `Black picture at ${timeList(mid.map((s) => s.startMs))}. Check those moments with look; a black stretch is usually a cut past the clip's end or a missing visual.`,
    });
  }
  return out;
}

/**
 * Frozen stretches with at least FROZEN_MIN_MS of sound and moving-meant picture (not black,
 * not a held card) in them.
 */
function frozenWarning(log: QaLog, held: readonly Stretch[]): OutputWarning[] {
  const frozen = frozenStretches(log.frameDiffs).filter((f) => {
    const covered = (by: readonly Stretch[]) => by.reduce((sum, b) => sum + overlap(f, b), 0);
    const left = length(f) - covered(log.black) - covered(log.silent) - covered(held);
    return left >= FROZEN_MIN_MS;
  });
  if (frozen.length === 0) return [];
  const where = timeList(frozen.map((s) => s.startMs));
  return [
    {
      code: 'OUTPUT_FROZEN',
      message: `The picture freezes while the sound goes on at ${where}. Check it with look: the clip's video may end before its audio, or a still is held too long.`,
    },
  ];
}

function silenceWarning(log: QaLog, ctx: QaContext): OutputWarning[] {
  if (!ctx.expectSound || log.silent.length === 0) return [];
  const longest = Math.max(...log.silent.map(length));
  return [
    {
      code: 'OUTPUT_SILENCE',
      message: `Silence at ${timeList(log.silent.map((s) => s.startMs))} (longest ${seconds(longest)}). Cut the pause, or add music under it.`,
    },
  ];
}

function letterboxWarning(ctx: QaContext): OutputWarning[] {
  const { band, size } = ctx;
  if (band === undefined) return [];
  return [
    {
      code: 'OUTPUT_LETTERBOX',
      message: `The reel has flat bars: the picture fills only ${String(band.width)}×${String(band.height)} of the ${String(size.width)}×${String(size.height)} frame. Check it with look; on a phone the bars read as a mistake.`,
    },
  ];
}

function edgePeak(edge: CutEdge, peaks: readonly ChunkPeak[]): number | undefined {
  const inside = peaks.filter(
    (p) => p.sample < edge.endSample && p.sample + CHUNK_SAMPLES > edge.startSample,
  );
  return inside.length === 0 ? undefined : Math.max(...inside.map((p) => p.db));
}

/** Cuts whose source audio is loud right at the edge: the cut likely clips a word. */
function cutWarning(log: QaLog, edges: readonly CutEdge[]): OutputWarning[] {
  if (log.sourcePeakDb === undefined) return [];
  const threshold = Math.max(EDGE_FLOOR_DB, log.sourcePeakDb - EDGE_REL_DB);
  const loud = edges.filter((edge) => (edgePeak(edge, log.edgePeaks) ?? -Infinity) > threshold);
  const cuts = [...new Set(loud.map((e) => e.cutMs))].sort((a, b) => a - b);
  if (cuts.length === 0) return [];
  return [
    {
      code: 'CUT_IN_SOUND',
      message: `The cut${cuts.length > 1 ? 's' : ''} at ${timeList(cuts)} land${cuts.length > 1 ? '' : 's'} in sound, not a pause: a word may be clipped. Check the words around ${cuts.length > 1 ? 'them' : 'it'} and move the cut to the pause.`,
    },
  ];
}

/** Every warning the measurements support, in a fixed order. */
export function outputWarnings(log: QaLog, ctx: QaContext): OutputWarning[] {
  return [
    ...blackWarnings(log.black, ctx.durationMs),
    ...frozenWarning(log, ctx.held ?? []),
    ...silenceWarning(log, ctx),
    ...letterboxWarning(ctx),
    ...cutWarning(log, ctx.edges),
  ];
}
