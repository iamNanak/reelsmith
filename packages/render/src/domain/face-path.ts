/**
 * A smoothed path of the main face's centre over source time, from face-track.json samples
 * (boxes as fractions of the rotated source frame). Gaps (no face seen) hold the nearest seen
 * position, then a centred moving average removes detector jitter, so a punch-in never shakes.
 */

/** A face-track sample: `box` is missing when no face was seen. */
export interface FaceSample {
  readonly atMs: number;
  readonly box?:
    { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined;
}

export interface FacePoint {
  readonly atMs: number;
  readonly x: number;
  readonly y: number;
}

/** Half the averaging window: ±250 ms around each sample. */
const FACE_SMOOTH_HALF_MS = 250;

function centres(samples: readonly FaceSample[]): (FacePoint | undefined)[] {
  return samples.map(({ atMs, box }) =>
    box === undefined ? undefined : { atMs, x: box.x + box.w / 2, y: box.y + box.h / 2 },
  );
}

/** Fills each gap with the last seen centre (or the first one, before any was seen). */
function filled(samples: readonly FaceSample[]): FacePoint[] {
  const points = centres(samples);
  const first = points.find((point) => point !== undefined);
  if (first === undefined) return [];
  let last = first;
  return samples.map(({ atMs }, i) => {
    last = points[i] ?? last;
    return { atMs, x: last.x, y: last.y };
  });
}

/** Mean of the points within ±halfMs of each point (a sliding window, so O(n)). */
function averaged(points: readonly FacePoint[], halfMs: number): FacePoint[] {
  const window: FacePoint[] = [];
  let next = 0;
  let sum = { x: 0, y: 0 };
  return points.map((point) => {
    for (; next < points.length; next += 1) {
      const entering = points[next] as FacePoint;
      if (entering.atMs > point.atMs + halfMs) break;
      window.push(entering);
      sum = { x: sum.x + entering.x, y: sum.y + entering.y };
    }
    while ((window[0] as FacePoint).atMs < point.atMs - halfMs) {
      const leaving = window.shift() as FacePoint;
      sum = { x: sum.x - leaving.x, y: sum.y - leaving.y };
    }
    return { atMs: point.atMs, x: sum.x / window.length, y: sum.y / window.length };
  });
}

/** Smoothed centres in time order; empty when the track never saw a face. */
export function smoothFacePath(
  samples: readonly FaceSample[],
  halfMs = FACE_SMOOTH_HALF_MS,
): FacePoint[] {
  const sorted = [...samples].sort((a, b) => a.atMs - b.atMs);
  return averaged(filled(sorted), halfMs);
}

function lastAtOrBefore(path: readonly FacePoint[], ms: number): number {
  let lo = 0;
  let hi = path.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((path[mid]?.atMs ?? 0) <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The face centre at `ms`, linearly between samples and held past the ends. */
export function faceAt(path: readonly FacePoint[], ms: number): { x: number; y: number } {
  const i = lastAtOrBefore(path, ms);
  const a = path[i];
  const b = path[i + 1] ?? a;
  if (a === undefined || b === undefined) return { x: 0.5, y: 0.5 };
  if (ms <= a.atMs || b.atMs === a.atMs) return { x: a.x, y: a.y };
  const t = Math.min(1, (ms - a.atMs) / (b.atMs - a.atMs));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
