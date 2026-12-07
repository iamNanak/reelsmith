import type { CropMove, CropPoint } from './crop-path.js';

/**
 * The deterministic "camera operator" behind auto-reframe. It sees where the crop SHOULD be
 * on every output frame (centred on the face) and decides where it IS:
 * - it holds still while the wanted position stays inside a dead zone around the crop;
 * - when the face has left the dead zone for `confirm` frames (so one-frame detector blips
 *   never move it), it eases to where the face will be when the move ends (`ease` frames,
 *   smoothstep): the reel is rendered offline, so it can look ahead instead of lagging;
 * - at a cut it jumps, never eases across it; a move that would not finish before the next
 *   cut waits for that cut instead (or is dropped in the last shot when too short).
 */

/** A stretch of output frames with no cut inside: [start, end). */
export interface FrameRun {
  readonly start: number;
  readonly end: number;
}

export interface FollowTiming {
  /** Ease length of a big move, in frames. */
  readonly ease: number;
  /** Frames the face must stay outside the dead zone before the crop moves. */
  readonly confirm: number;
  /** Shortest ease allowed at the end of the reel; shorter moves are dropped. */
  readonly minEase: number;
}

export interface FollowInput {
  /** Wanted top-left per output frame, already clamped inside the frame. */
  readonly wanted: readonly CropPoint[];
  readonly runs: readonly FrameRun[];
  /** Largest top-left on each axis (even). */
  readonly limit: CropPoint;
  /** Dead zone half-size in pixels on each axis. */
  readonly zone: CropPoint;
  readonly timing: FollowTiming;
}

export interface Followed {
  readonly start: CropPoint;
  readonly moves: CropMove[];
}

function evenWithin(value: number, limit: number): number {
  return Math.min(limit, Math.max(0, 2 * Math.round(value / 2)));
}

function snap(point: CropPoint, limit: CropPoint): CropPoint {
  return { x: evenWithin(point.x, limit.x), y: evenWithin(point.y, limit.y) };
}

function farApart(a: CropPoint, b: CropPoint, zone: CropPoint): boolean {
  return Math.abs(a.x - b.x) > zone.x || Math.abs(a.y - b.y) > zone.y;
}

function outside(input: FollowInput, at: number, pos: CropPoint): boolean {
  const want = input.wanted[at];
  return want !== undefined && farApart(want, pos, input.zone);
}

/** The face is out of the dead zone at `at` and stays out for `confirm` frames (within the run). */
function confirmed(
  input: FollowInput,
  state: State,
  at: { run: FrameRun; frame: number },
): boolean {
  const until = Math.min(at.run.end, at.frame + Math.max(1, input.timing.confirm));
  for (let k = at.frame; k < until; k += 1) if (!outside(input, k, state.pos)) return false;
  return true;
}

interface State {
  pos: CropPoint;
  readonly moves: CropMove[];
}

function moveTo(state: State, target: CropPoint, at: { start: number; frames: number }): void {
  const dx = target.x - state.pos.x;
  const dy = target.y - state.pos.y;
  if (dx === 0 && dy === 0) return;
  state.moves.push({ startFrame: at.start, frames: at.frames, dx, dy });
  state.pos = target;
}

/** Eases inside one run; returns the frame to look at next. */
function easeFrom(
  input: FollowInput,
  state: State,
  ctx: { run: FrameRun; at: number; last: boolean },
): number {
  const { run, at } = ctx;
  const { ease, minEase } = input.timing;
  const frames = Math.min(ease, run.end - at);
  if (frames < ease && (!ctx.last || frames < minEase)) return run.end;
  const target = snap(input.wanted[at + frames - 1] ?? state.pos, input.limit);
  // The face is heading back by the time the move would end: no small nudge, look again.
  if (!farApart(target, state.pos, input.zone)) return at + 1;
  moveTo(state, target, { start: at, frames });
  return at + frames;
}

function followRun(input: FollowInput, state: State, index: number): void {
  const run = input.runs[index] as FrameRun;
  if (index > 0 && outside(input, run.start, state.pos)) {
    moveTo(state, snap(input.wanted[run.start] ?? state.pos, input.limit), {
      start: run.start,
      frames: 0,
    });
  }
  const last = index === input.runs.length - 1;
  let at = run.start;
  while (at < run.end) {
    const moving = confirmed(input, state, { run, frame: at });
    at = moving ? easeFrom(input, state, { run, at, last }) : at + 1;
  }
}

/** The crop's resting start and its moves for the whole reel. */
export function followCrop(input: FollowInput): Followed {
  const first = input.wanted[0] ?? { x: input.limit.x / 2, y: input.limit.y / 2 };
  const state: State = { pos: snap(first, input.limit), moves: [] };
  const start = state.pos;
  for (let i = 0; i < input.runs.length; i += 1) followRun(input, state, i);
  return { start, moves: state.moves };
}
