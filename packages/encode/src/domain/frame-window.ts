import type { FrameRate } from '@reelsmith/schema';
import { filter, type Filter } from './filter-graph.js';
import type { FrameSpan, FrameSpanPlan } from './frame-spans.js';
import type { LutRange } from './grade-ranges.js';
import { renderExprOn, selectExpr } from './select-expr.js';

/**
 * A draft window: decode from just before the window instead of from the start of the clip,
 * and hand over only chosen output frames, numbered and graded exactly as the full render
 * numbers and grades them.
 *
 * Each input is seeked to just before the window, its grid frames are kept by `pts` (which
 * survives the seek, unlike `n`), renumbered from the window's first frame, and a final
 * `select` (deliverExpr) drops the frames in between the chosen ones. The command itself has
 * no end bound (ffmpeg would decode on to the end of the file): the reader stops ffmpeg once
 * the last chosen frame has arrived (open-source-frames.ts).
 */

/** Output frames [from, to) where a grade range fades in or out. */
export interface FadeSpan {
  readonly from: number;
  readonly to: number;
}

export interface WindowRequest {
  /** Ascending, unique output frames to deliver (onlyProblem checks them). */
  readonly only: readonly number[];
  readonly rate: FrameRate;
  /** Grid pts of the video's first frame: the full render's n = pts − offset. */
  readonly offset: number;
  /** Grade fades (lutFades): a fade under way at the window start pulls the start back. */
  readonly fades?: readonly FadeSpan[];
}

/** A kept stretch inside the window: source frames, and where it starts in the window. */
type WindowSpan = Pick<FrameSpan, 'startFrame' | 'endFrame' | 'outputStartFrame'>;

export interface FrameWindow {
  /** First decoded output frame; the crop path and LUT ranges shift by it. */
  readonly firstFrame: number;
  /** Last decoded output frame (inclusive). */
  readonly lastFrame: number;
  /** The plan's spans clipped to the window; outputStartFrame counts from firstFrame. */
  readonly spans: readonly WindowSpan[];
  /**
   * Where ffmpeg seeks the video: inputSeek with the request's offset and no clamp. Exact; the
   * command prints each input's inputSeek with 6 decimals (well inside the pre-roll).
   */
  readonly seekSec: number;
  /** The chosen frames, counted from firstFrame. */
  readonly deliver: readonly number[];
}

/** Seconds decoded before the window, so the grid's first kept frame is never cut off. */
export const PRE_ROLL_SEC = 0.5;

/**
 * The window start: the first chosen frame, pulled back to the start of a grade fade under way
 * there, again and again while another fade is still under way at the new start (a fade-out
 * overlapping the next range's fade-in).
 */
function firstFrameOf(first: number, fades: readonly FadeSpan[]): number {
  let at = first;
  for (let inside = fades.find((f) => f.from < at && at < f.to); inside !== undefined;) {
    at = inside.from;
    inside = fades.find((f) => f.from < at && at < f.to);
  }
  return at;
}

/** Why `only` cannot be a window of a reel of `frameCount` frames; undefined when it can. */
export function onlyProblem(only: readonly number[], frameCount: number): string | undefined {
  if (only.length === 0) return 'a window needs at least one frame';
  if (!only.every(Number.isInteger)) return 'window frames must be whole frame numbers';
  if (only.some((frame, k) => k > 0 && frame <= (only[k - 1] ?? frame)))
    return 'window frames must be strictly ascending';
  const last = only.at(-1) ?? 0;
  if ((only[0] ?? 0) < 0 || last >= frameCount)
    return `window frames must be in 0–${String(frameCount - 1)}`;
  return undefined;
}

/** One input of the window's command, on the shared grid. */
export interface InputGrid {
  /** Grid pts of the input's first frame. */
  readonly offset: number;
  /**
   * Grid frames the input holds (estimate). The seek never passes its last one, so a window
   * in the held tail (tpad) still decodes the frames tpad repeats.
   */
  readonly frames?: number;
}

/** Where ffmpeg seeks one input: PRE_ROLL_SEC before the window's first kept frame, ≥ 0. */
export function inputSeek(
  win: Pick<FrameWindow, 'spans'>,
  rate: FrameRate,
  input: InputGrid,
): number {
  const first = win.spans[0]?.startFrame ?? 0;
  const from = input.frames === undefined ? first : Math.min(first, input.frames - 1);
  return Math.max(0, ((from + input.offset) * rate.den) / rate.num - PRE_ROLL_SEC);
}

function clipSpans(plan: FrameSpanPlan, from: number, to: number): WindowSpan[] {
  const spans: WindowSpan[] = [];
  for (const span of plan.spans) {
    const length = span.endFrame - span.startFrame;
    const lo = Math.max(from, span.outputStartFrame);
    const hi = Math.min(to + 1, span.outputStartFrame + length);
    if (hi <= lo) continue;
    const startFrame = span.startFrame + lo - span.outputStartFrame;
    spans.push({ startFrame, endFrame: startFrame + hi - lo, outputStartFrame: lo - from });
  }
  return spans;
}

export function windowPlan(plan: FrameSpanPlan, req: WindowRequest): FrameWindow {
  const [first] = req.only;
  const last = req.only.at(-1);
  if (first === undefined || last === undefined)
    throw new Error('a window needs at least one frame');
  const firstFrame = firstFrameOf(first, req.fades ?? []);
  const spans = clipSpans(plan, firstFrame, last);
  return {
    firstFrame,
    lastFrame: last,
    spans,
    seekSec: inputSeek({ spans }, req.rate, { offset: req.offset }),
    deliver: req.only.map((frame) => frame - firstFrame),
  };
}

/** The frames where each range fades in or out (empty fades are left out). */
export function lutFades(ranges: readonly LutRange[]): FadeSpan[] {
  return ranges.flatMap((range) => [
    ...(range.fullFrom > range.fadeInFrom ? [{ from: range.fadeInFrom, to: range.fullFrom }] : []),
    ...(range.endBefore > range.fullTo ? [{ from: range.fullTo, to: range.endBefore }] : []),
  ]);
}

interface WindowGridOptions {
  readonly rate: FrameRate;
  /** Grid pts of this input's first frame (video and mask may differ). */
  readonly offset: number;
  readonly holdFrames?: number;
}

/**
 * frameGridFilters for a window: the same fps and tail hold, but the select tests grid `pts`
 * (after `-ss … -copyts` the frame counter `n` no longer starts at the file's first frame).
 */
export function windowGridFilters(win: FrameWindow, opts: WindowGridOptions): Filter[] {
  const { num, den } = opts.rate;
  const holdFrames = opts.holdFrames ?? 0;
  const on = { variable: 'pts', offset: opts.offset } as const;
  return [
    filter('fps', { fps: `${String(num)}/${String(den)}` }),
    ...(holdFrames > 0 ? [filter('tpad', { stop_mode: 'clone', stop: holdFrames })] : []),
    filter('select', [renderExprOn(selectExpr(win.spans), on)]),
    filter('setpts', [`N*${String(den)}/${String(num)}/TB`]),
  ];
}

interface Run {
  readonly from: number;
  readonly to: number;
  readonly step: number;
}

/** How many frames from `at` on share the step of the first pair (1 when no pair). */
function runLength(frames: readonly number[], at: number): number {
  const step = (frames[at + 1] ?? 0) - (frames[at] ?? 0);
  let end = at + 1;
  while (end < frames.length && (frames[end] ?? 0) - (frames[end - 1] ?? 0) === step) end += 1;
  return end - at;
}

/**
 * Greedy runs of one constant step: [3, 10, 12, 14] → 3 alone, then 10–14 by 2. A pair with
 * more frames after it stands alone at its first frame, so the next frame can lead a longer run.
 */
function runsOf(frames: readonly number[]): Run[] {
  const runs: Run[] = [];
  let at = 0;
  while (at < frames.length) {
    const found = runLength(frames, at);
    const length = found === 2 && at + 2 < frames.length ? 1 : found;
    const from = frames[at] ?? 0;
    const to = frames[at + length - 1] ?? from;
    runs.push({ from, to, step: length === 1 ? 0 : (to - from) / (length - 1) });
    at += length;
  }
  return runs;
}

function runExpr({ from, to, step }: Run): string {
  const [a, b] = [String(from), String(to)];
  if (step === 0) return `eq(n,${a})`;
  if (step === 1) return `between(n,${a},${b})`;
  return `between(n,${a},${b})*not(mod(n-${a},${String(step)}))`;
}

/** The `select` expression that keeps exactly the `deliver` frames of the window. */
export function deliverExpr(deliver: readonly number[]): string {
  return runsOf(deliver).map(runExpr).join('+');
}
