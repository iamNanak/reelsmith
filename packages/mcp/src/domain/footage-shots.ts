/**
 * Shots mined from the user's own long footage (a trailer, news): scdet cuts split the file,
 * tiny grey samples tell black, fading, near-static and title-card stretches apart, and what
 * must be cropped off (bars, burned-in text, logos). Pure.
 */
import {
  frameEdges,
  shotCrop,
  type FrameEdges,
  type FrameSize,
  type ShotCrop,
} from './footage-frame.js';

/** One grey sample of the file, a few a second. */
export interface FrameSample {
  readonly atMs: number;
  /** Mean luma, 0–255. */
  readonly luma: number;
  /** Mean absolute change from the sample before, 0–1. */
  readonly motion: number;
  /** Looks like text on a plain dark ground. */
  readonly textLike: boolean;
  /** Bars, bottom text and corners, when the sample was read with its size. */
  readonly edges?: FrameEdges;
}

/** `overlay`: so much is bars, burned-in text or logo that too little picture is left. */
export type ShotDrop = 'short' | 'black' | 'static' | 'overlay';

export interface MinedShot {
  readonly startMs: number;
  readonly endMs: number;
  readonly luma: number;
  readonly motion: number;
  /** Mostly a title card: used only when the line names the file. */
  readonly title: boolean;
  /** Bands to cut off the top and bottom. */
  readonly crop: ShotCrop;
}

export interface MinedFile {
  readonly shots: readonly MinedShot[];
  readonly dropped: Readonly<Record<ShotDrop, number>>;
}

/** The shortest shot kept: a 1.5 s piece plus a few frames clear of each cut. */
export const MIN_SHOT_MS = 1750;
/** Longer shots are split so one long take can serve more than one beat. */
const MAX_SHOT_MS = 6000;
const BLACK_LUMA = 18;
/** Edge samples darker than this share of the shot's median are a fade. */
const FADE_SHARE = 0.6;
const STATIC_MOTION = 0.004;
/** A sample this different from the one before is a cut scdet missed (a soft cut). */
const CUT_MOTION = 0.3;
/** At least this much of the picture's height must be left after the crop. */
export const MIN_KEPT_HEIGHT = 0.55;
const MOVING = 0.01;
/** The first sample after a cut compares across it, so its motion is ignored. */
const AFTER_CUT_MS = 300;
/** fps sampling rounds to the nearest frame, so a sample just before a cut can show the next shot. */
const BEFORE_CUT_MS = 150;
const DARK_PIXEL = 48;
const BRIGHT_PIXEL = 150;

/** Mean luma, motion against the previous sample and a text-on-dark guess for a grey frame. */
export function sampleOf(
  frame: Uint8Array,
  at: { atMs: number; previous?: Uint8Array | undefined; size?: FrameSize },
): FrameSample {
  let sum = 0;
  let dark = 0;
  let bright = 0;
  let change = 0;
  for (let i = 0; i < frame.length; i += 1) {
    const v = frame[i] ?? 0;
    sum += v;
    if (v < DARK_PIXEL) dark += 1;
    else if (v > BRIGHT_PIXEL) bright += 1;
    if (at.previous !== undefined) change += Math.abs(v - (at.previous[i] ?? 0));
  }
  const n = Math.max(1, frame.length);
  const brightShare = bright / n;
  const sample = {
    atMs: at.atMs,
    luma: sum / n,
    motion: at.previous === undefined ? 0 : change / n / 255,
    textLike: dark / n >= 0.75 && brightShare >= 0.004 && brightShare <= 0.2,
  };
  return withEdges(sample, frame, at.size);
}

const withEdges = (sample: FrameSample, frame: Uint8Array, size: FrameSize | undefined) =>
  size === undefined ? sample : { ...sample, edges: frameEdges(frame, size) };

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** The span without black or fading samples at either end. */
function trimmed(span: { startMs: number; endMs: number }, inside: readonly FrameSample[]) {
  const mid = median(inside.map((s) => s.luma));
  const dim = (s: FrameSample) => !s.textLike && (s.luma < BLACK_LUMA || s.luma < mid * FADE_SHARE);
  let first = 0;
  let last = inside.length - 1;
  while (first <= last && dim(inside[first] as FrameSample)) first += 1;
  while (last >= first && dim(inside[last] as FrameSample)) last -= 1;
  if (first > last) return undefined;
  const startMs = first === 0 ? span.startMs : (inside[first] as FrameSample).atMs;
  const endMs = last === inside.length - 1 ? span.endMs : (inside[last + 1] as FrameSample).atMs;
  return { startMs, endMs, kept: inside.slice(first, last + 1) };
}

function split(shot: MinedShot): MinedShot[] {
  const length = shot.endMs - shot.startMs;
  const count = Math.ceil(length / MAX_SHOT_MS);
  const step = Math.round(length / count);
  return Array.from({ length: count }, (_, k) => ({
    ...shot,
    startMs: shot.startMs + k * step,
    endMs: k === count - 1 ? shot.endMs : shot.startMs + (k + 1) * step,
  }));
}

function judge(
  span: { startMs: number; endMs: number },
  samples: readonly FrameSample[],
): MinedShot | ShotDrop {
  const inside = samples.filter(
    (s) => s.atMs >= span.startMs && s.atMs < span.endMs - BEFORE_CUT_MS,
  );
  if (span.endMs - span.startMs < MIN_SHOT_MS || inside.length === 0) return 'short';
  const kept = trimmed(span, inside);
  if (kept === undefined) return 'black';
  if (kept.endMs - kept.startMs < MIN_SHOT_MS) return 'short';
  const moving = kept.kept.filter((s) => s.atMs >= span.startMs + AFTER_CUT_MS);
  const motion = median(moving.map((s) => s.motion));
  const title = kept.kept.filter((s) => s.textLike).length * 2 > kept.kept.length;
  if (motion < STATIC_MOTION && !title) return 'static';
  const crop = cropOf(kept.kept, motion);
  if (1 - crop.top - crop.bottom < MIN_KEPT_HEIGHT) return 'overlay';
  const luma = Math.round(kept.kept.reduce((sum, s) => sum + s.luma, 0) / kept.kept.length);
  return { startMs: kept.startMs, endMs: kept.endMs, luma, motion, title, crop };
}

/** The crop from the shot's first, middle and last samples. */
function cropOf(kept: readonly FrameSample[], motion: number): ShotCrop {
  const picks = [kept[0], kept[Math.floor(kept.length / 2)], kept.at(-1)];
  const edges = picks.flatMap((s) => (s?.edges === undefined ? [] : [s.edges]));
  return shotCrop(edges, motion >= MOVING);
}

/** scdet's cuts plus the soft ones the samples show, sorted. */
function allCuts(cutsMs: readonly number[], samples: readonly FrameSample[]): number[] {
  const soft = samples
    .filter((s) => s.motion >= CUT_MOTION)
    .map((s) => s.atMs)
    .filter((at) => cutsMs.every((c) => Math.abs(c - at) > AFTER_CUT_MS));
  return [...cutsMs, ...soft].sort((a, b) => a - b);
}

/** Cuts and samples → the usable shots of one file, and how many were dropped and why. */
export function mineShots(req: {
  readonly cutsMs: readonly number[];
  readonly durationMs: number;
  readonly samples: readonly FrameSample[];
}): MinedFile {
  const cuts = allCuts(req.cutsMs, req.samples).filter((c) => c > 0 && c < req.durationMs);
  const edges = [0, ...cuts, req.durationMs];
  const dropped: Record<ShotDrop, number> = { short: 0, black: 0, static: 0, overlay: 0 };
  const shots: MinedShot[] = [];
  for (let k = 0; k + 1 < edges.length; k += 1) {
    const span = { startMs: edges[k] ?? 0, endMs: edges[k + 1] ?? 0 };
    const verdict = judge(span, req.samples);
    if (typeof verdict === 'string') dropped[verdict] += 1;
    else shots.push(...split(verdict));
  }
  return { shots, dropped };
}

const lightOf = (luma: number): string | undefined => {
  if (luma < 60) return 'dark';
  return luma > 170 ? 'bright' : undefined;
};

const paceOf = (motion: number): string | undefined => {
  if (motion > 0.05) return 'busy';
  return motion < 0.01 ? 'calm' : undefined;
};

/** Plain words for a shot's look, so a line can ask for "dark" or "busy" footage. */
export function lookTags(shot: Pick<MinedShot, 'luma' | 'motion' | 'title'>): string[] {
  return [lightOf(shot.luma), paceOf(shot.motion), shot.title ? 'title' : undefined].filter(
    (t): t is string => t !== undefined,
  );
}
