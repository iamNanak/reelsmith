/**
 * The main face's centre over source time, from face-track.json samples (boxes as fractions
 * of the display frame). Gaps (no face seen) hold the nearest seen centre. A sudden jump that
 * then stays put is a shot change inside the clip (a multi-camera podcast, a speaker switch);
 * the track is split there, and each shot is smoothed on its own with a centred moving
 * average, so smoothing never blends two shots. Render keeps its own face path for camera
 * aim (0003: encode and render never import each other).
 */

/** A face-track sample: `box` is missing when no face was seen. */
export interface FaceSample {
  readonly atMs: number;
  readonly box?:
    { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined;
}

export interface FaceCentre {
  readonly atMs: number;
  readonly x: number;
  readonly y: number;
}

export interface FacePath {
  /** Smoothed centres in time order; empty when the track never saw a face. */
  readonly centres: readonly FaceCentre[];
  /** Source ms where a new shot starts (the reframe jumps there instead of easing). */
  readonly shotStartsMs: readonly number[];
}

/** Half the averaging window: ±250 ms around each sample. */
const SMOOTH_HALF_MS = 250;
/** A centre move larger than this (fraction of the frame) between two samples is a jump. */
const JUMP = 0.15;
/** ...and it is a new shot only if the face stays within STAY for HOLD_MS before and after. */
const STAY = 0.05;
const HOLD_MS = 300;

function filled(samples: readonly FaceSample[]): FaceCentre[] {
  const seen = samples.map(({ atMs, box }) =>
    box === undefined ? undefined : { atMs, x: box.x + box.w / 2, y: box.y + box.h / 2 },
  );
  let last = seen.find((centre) => centre !== undefined);
  if (last === undefined) return [];
  return samples.map(({ atMs }, i) => {
    last = seen[i] ?? last;
    return { atMs, x: last?.x ?? 0.5, y: last?.y ?? 0.5 };
  });
}

const apart = (a: FaceCentre, b: FaceCentre, limit: number): boolean =>
  Math.abs(a.x - b.x) > limit || Math.abs(a.y - b.y) > limit;

function isShotStart(points: readonly FaceCentre[], i: number): boolean {
  const here = points[i];
  const before = points[i - 1];
  if (here === undefined || before === undefined || !apart(here, before, JUMP)) return false;
  // Steady on both sides, so the return from a one-sample detector flip is not a shot either.
  const after = points.slice(i).filter((point) => point.atMs <= here.atMs + HOLD_MS);
  const prior = points.slice(0, i).filter((point) => point.atMs >= before.atMs - HOLD_MS);
  return (
    after.every((point) => !apart(point, here, STAY)) &&
    prior.every((point) => !apart(point, before, STAY))
  );
}

function averaged(points: readonly FaceCentre[], halfMs: number): FaceCentre[] {
  let lo = 0;
  let hi = 0;
  let sum = { x: 0, y: 0 };
  return points.map((point) => {
    for (; hi < points.length && (points[hi] as FaceCentre).atMs <= point.atMs + halfMs; hi += 1) {
      const entering = points[hi] as FaceCentre;
      sum = { x: sum.x + entering.x, y: sum.y + entering.y };
    }
    for (; (points[lo] as FaceCentre).atMs < point.atMs - halfMs; lo += 1) {
      const leaving = points[lo] as FaceCentre;
      sum = { x: sum.x - leaving.x, y: sum.y - leaving.y };
    }
    const count = hi - lo;
    return { atMs: point.atMs, x: sum.x / count, y: sum.y / count };
  });
}

/** Shots found in the track, each smoothed on its own. */
export function facePath(samples: readonly FaceSample[], halfMs = SMOOTH_HALF_MS): FacePath {
  const points = filled([...samples].sort((a, b) => a.atMs - b.atMs));
  const starts = points.flatMap((_, i) => (isShotStart(points, i) ? [i] : []));
  const bounds = [0, ...starts, points.length];
  const centres = bounds
    .slice(1)
    .flatMap((end, k) => averaged(points.slice(bounds[k], end), halfMs));
  return { centres, shotStartsMs: starts.map((i) => (points[i] as FaceCentre).atMs) };
}

function lastAtOrBefore(path: readonly FaceCentre[], ms: number): number {
  let lo = 0;
  let hi = path.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((path[mid]?.atMs ?? 0) <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The centre at `ms`, held past both ends. Linear between samples of one shot; across a shot
 * start it holds the earlier sample, so a cut never slides.
 */
export function centreAt(path: FacePath, ms: number): { x: number; y: number } {
  const { centres } = path;
  const i = lastAtOrBefore(centres, ms);
  const a = centres[i];
  const b = centres[i + 1] ?? a;
  if (a === undefined || b === undefined) return { x: 0.5, y: 0.5 };
  if (ms <= a.atMs || b.atMs === a.atMs || path.shotStartsMs.includes(b.atMs)) {
    return { x: a.x, y: a.y };
  }
  const t = Math.min(1, (ms - a.atMs) / (b.atMs - a.atMs));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
