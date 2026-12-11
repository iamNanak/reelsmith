/**
 * A moving crop window over the cover-fitted frame, in output frame numbers. It rests at
 * `start` and changes only through `moves`: a jump (`frames` 0, on a cut) or a smoothstep ease.
 * `cropAt` (JavaScript) and `cropExpr` (an FFmpeg expression in `n`) compute the SAME numbers
 * in the same order, so the footage, the person mask (both cropped by FFmpeg) and render's
 * camera (told the crop per frame) all agree.
 */

export interface CropPoint {
  readonly x: number;
  readonly y: number;
}

export interface CropMove {
  /** First output frame of the move. */
  readonly startFrame: number;
  /** Ease length in frames; 0 = jump at startFrame. */
  readonly frames: number;
  /** Change in pixels (even, so every resting position is even for 4:2:0). */
  readonly dx: number;
  readonly dy: number;
}

export interface CropPath {
  /** The display frame scaled to cover the canvas (coverFit's scaleWidth × scaleHeight). */
  readonly scaled: { readonly width: number; readonly height: number };
  readonly start: CropPoint;
  readonly moves: readonly CropMove[];
}

type Axis = 'x' | 'y';

const deltaOf = (move: CropMove, axis: Axis): number => (axis === 'x' ? move.dx : move.dy);

/** `d` times the smoothstep progress at frame n, in exactly the FFmpeg expression's order. */
function term(move: CropMove, d: number, n: number): number {
  if (move.frames === 0) return d * (n >= move.startFrame ? 1 : 0);
  const p = Math.min(1, Math.max(0, (n - move.startFrame) / move.frames));
  return d * p * p * (3 - 2 * p);
}

function axisAt(path: CropPath, axis: Axis, n: number): number {
  let value = path.start[axis];
  for (const move of path.moves) {
    const d = deltaOf(move, axis);
    if (d !== 0) value = value + term(move, d, n);
  }
  return 2 * Math.floor(value / 2);
}

/** The crop's top-left corner at output frame n (even integers). */
export function cropAt(path: CropPath, n: number): CropPoint {
  return { x: axisAt(path, 'x', n), y: axisAt(path, 'y', n) };
}

function termExpr(move: CropMove, delta: number): string {
  const s = String(move.startFrame);
  const d = delta < 0 ? `(${String(delta)})` : String(delta);
  if (move.frames === 0) return `${d}*gte(n,${s})`;
  // A move that began before a window starts at a negative frame: `n+K`, never `n--K`.
  const since = move.startFrame < 0 ? `n+${String(-move.startFrame)}` : `n-${s}`;
  const p = `clip((${since})/${String(move.frames)},0,1)`;
  return `${d}*${p}*${p}*(3-2*${p})`;
}

/**
 * The FFmpeg `crop` expression for one axis (evaluated per frame, `n` = output frame).
 * A plain number when that axis never moves.
 */
export function cropExpr(path: CropPath, axis: Axis): string {
  const terms = path.moves
    .filter((move) => deltaOf(move, axis) !== 0)
    .map((move) => termExpr(move, deltaOf(move, axis)));
  const start = String(path.start[axis]);
  if (terms.length === 0) return start;
  return `2*floor((${[start, ...terms].join('+')})/2)`;
}

/**
 * The same path seen from output frame `by` on: frame n of the result is frame n + by of
 * `path`. Moves already under way (or done) get negative start frames, which `cropExpr`
 * prints as `n+K` / `gte(n,-K)`.
 */
export function shiftCropPath(path: CropPath, by: number): CropPath {
  return {
    ...path,
    moves: path.moves.map((move) => ({ ...move, startFrame: move.startFrame - by })),
  };
}
