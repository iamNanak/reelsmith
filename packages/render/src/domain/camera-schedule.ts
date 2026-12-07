import { isAccentKind, toOutputMs, type CameraMove, type Timeline } from '@reelsmith/schema';

/**
 * When camera moves happen in OUTPUT time. Plans write move ranges in source ms; a cut inside a
 * move splits it into several output windows, each remembering where it starts in the source,
 * so a zoom keeps easing on source time and simply jumps over the cut part.
 */
export interface CameraWindow {
  readonly move: CameraMove;
  readonly outputStartMs: number;
  readonly outputEndMs: number;
  readonly sourceStartMs: number;
}

/** The camera at one output instant: the move, its scale now, and the source time. */
export interface CameraState {
  readonly move: CameraMove;
  readonly scale: number;
  readonly sourceMs: number;
}

function windowsFor(move: CameraMove, timeline: Timeline): CameraWindow[] {
  return timeline.segments.flatMap((segment) => {
    const start = Math.max(segment.sourceStartMs, move.range.startMs);
    const end = Math.min(segment.sourceEndMs, move.range.endMs);
    if (end <= start) return [];
    const outputStartMs = toOutputMs(timeline, start);
    const outputEndMs = toOutputMs(timeline, end);
    if (outputStartMs === undefined || outputEndMs === undefined) return [];
    return [{ move, outputStartMs, outputEndMs, sourceStartMs: start }];
  });
}

/** Every base move's (punch-in, zoom) kept stretches, in output order. Accents are separate. */
export function cameraWindows(moves: readonly CameraMove[], timeline: Timeline): CameraWindow[] {
  return moves
    .filter((move) => !isAccentKind(move.kind))
    .flatMap((move) => windowsFor(move, timeline))
    .sort((a, b) => a.outputStartMs - b.outputStartMs);
}

/** Slow in, slow out (smoothstep). */
export function easeInOut(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return p * p * (3 - 2 * p);
}

function scaleAt(move: CameraMove, sourceMs: number): number {
  if (move.kind === 'punch-in') return move.scale;
  const length = move.range.endMs - move.range.startMs;
  const progress = length <= 0 ? 1 : (sourceMs - move.range.startMs) / length;
  return 1 + (move.scale - 1) * easeInOut(progress);
}

/**
 * The camera at `outputMs`, or undefined when no move is on. A punch-in holds its scale for
 * the whole range; a zoom eases from 1 to its scale across the range. Both end back at 1.
 */
export function cameraAt(
  windows: readonly CameraWindow[],
  outputMs: number,
): CameraState | undefined {
  const window = windows.find((w) => w.outputStartMs <= outputMs && outputMs < w.outputEndMs);
  if (window === undefined) return undefined;
  const sourceMs = window.sourceStartMs + (outputMs - window.outputStartMs);
  return { move: window.move, scale: scaleAt(window.move, sourceMs), sourceMs };
}
