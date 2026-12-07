/**
 * Picks the face for one sample from the two BlazeFace models. Short range is the default: it is
 * tuned for a person near the camera, the usual reel. On wide shots it misses small faces, sits
 * off the head, or draws one oversize box over two distant heads (walk-and-talk-01,
 * fillers-pauses-01; P2-13); the long-range model sees those heads separately. Boxes are
 * fractions of the upright source frame.
 */
import type { FaceBox } from '@reelsmith/schema';

export interface ScoredFace {
  readonly score: number;
  readonly box: FaceBox;
}

/** A short-range box this many times the area of the long-range face inside it is oversize. */
export const OVERSIZE_AREA_RATIO = 3;
/** A long-range face with no short-range box around it needs mpface's default score. */
export const ALONE_MIN_SCORE = 0.6;
/** A long-range fill further than this (frame fractions) from the last face is another person. */
export const MAX_FILL_STEP = 0.25;
/** Long range runs on every n-th sample until it first changes a choice (see needsLongRange). */
export const LONG_PROBE_EVERY = 5;

const area = (box: FaceBox) => box.w * box.h;

function centreInside(inner: FaceBox, outer: FaceBox): boolean {
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return cx >= outer.x && cx <= outer.x + outer.w && cy >= outer.y && cy <= outer.y + outer.h;
}

const centre = (box: FaceBox) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

function distance(a: FaceBox, b: FaceBox): number {
  const p = centre(a);
  const q = centre(b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * A long-range face for a sample short range left empty: of those at ALONE_MIN_SCORE or more,
 * the one nearest the face chosen last, and none if that is over MAX_FILL_STEP away (a fill
 * never hops to another person, e.g. a bystander behind a cropped close-up); with no face
 * before it, the most confident.
 */
function fillFace(long: readonly ScoredFace[], previous: FaceBox | undefined) {
  const sure = long.filter((face) => face.score >= ALONE_MIN_SCORE).map((face) => face.box);
  const best = nearest(sure, previous);
  if (best === undefined || previous === undefined) return best;
  return distance(best, previous) <= MAX_FILL_STEP ? best : undefined;
}

/** The box nearest `previous`, or the first (most confident) when there is no previous face. */
function nearest(boxes: readonly FaceBox[], previous: FaceBox | undefined) {
  if (previous === undefined) return boxes[0];
  let best: FaceBox | undefined;
  for (const box of boxes) {
    if (best === undefined || distance(box, previous) < distance(best, previous)) best = box;
  }
  return best;
}

/**
 * The short-range box, unless it is empty or merged: no short-range face → a long-range fill
 * (`fillFace`); two or more long-range faces inside the short box, or one much smaller than it →
 * the one of those nearest the last face (the most confident when there is none). `long` is most confident first; `previous` is the last face
 * chosen in the clip.
 */
export function chooseFace(
  short: FaceBox | undefined,
  long: readonly ScoredFace[],
  previous?: FaceBox,
): FaceBox | undefined {
  if (short === undefined) return fillFace(long, previous);
  const inside = long.filter((face) => centreInside(face.box, short));
  const [best] = inside;
  if (best === undefined) return short;
  const merged = inside.length >= 2 || area(short) > OVERSIZE_AREA_RATIO * area(best.box);
  return merged
    ? (nearest(
        inside.map((face) => face.box),
        previous,
      ) ?? best.box)
    : short;
}

export interface LongRangeNeed {
  /** Sample number in the clip, from 0. */
  readonly index: number;
  readonly shortFound: boolean;
  /** Long range has already changed a choice in this clip: a wide shot, check every sample. */
  readonly wide: boolean;
}

/**
 * Whether to spend a long-range run (about five times a short-range one) on this sample: always
 * when short range sees nothing or the clip has shown itself wide, else every LONG_PROBE_EVERY-th
 * sample, so close-up clips pay a fifth of the cost.
 */
export function needsLongRange({ index, shortFound, wide }: LongRangeNeed): boolean {
  return wide || !shortFound || index % LONG_PROBE_EVERY === 0;
}
