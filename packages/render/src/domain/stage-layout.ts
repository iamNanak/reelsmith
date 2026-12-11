import type { StagePosition, TimeRange } from '@reelsmith/schema';
import type { FrameView, Rect, Size } from './geometry.js';

type Point = { readonly x: number; readonly y: number };

/**
 * A stage: the speaker cut out, shrunk and placed at the bottom of the frame over a plain
 * backdrop. The whole camera frame is drawn into `dest`, so the speaker keeps their framing.
 */
export interface StagePlace {
  readonly position: StagePosition;
  /** The speaker's width as a share of the frame width. */
  readonly scale: number;
}

/** Stages with no place of their own take these in turn, so the speaker moves beat to beat. */
const TURNS: readonly StagePlace[] = [
  { position: 'center', scale: 0.6 },
  { position: 'right', scale: 0.45 },
];

/** The place a stage asked for, else the next in turn. */
export function stagePlace(asked: StagePlace | undefined, index: number): StagePlace {
  return asked ?? TURNS[index % TURNS.length] ?? { position: 'center', scale: 0.6 };
}

/** The speaker's face on the camera frame, frame pixels: its centre across, its top and bottom. */
export interface StageFace {
  readonly cx: number;
  readonly top: number;
  readonly bottom: number;
}

/** Where the face's centre lands across the frame, per position. */
const FACE_X: Readonly<Record<StagePosition, number>> = { center: 0.5, right: 0.72, left: 0.28 };

/**
 * Where the whole frame lands: `scale` of its size, standing on the bottom edge; with the face
 * known, moved across so the face sits on its position's line.
 */
export function stageDest(place: StagePlace, size: Size, face?: StageFace): Rect {
  const width = size.width * place.scale;
  const height = size.height * place.scale;
  const left = { center: (size.width - width) / 2, right: size.width - width, left: 0 };
  const x =
    face === undefined
      ? left[place.position]
      : size.width * FACE_X[place.position] - face.cx * place.scale;
  return { x, y: size.height - height, width, height };
}

/**
 * The view that draws the whole frame into `dest`: a source rect larger than the frame, which
 * the canvas clips to the frame and maps onto `dest`.
 */
export function stageView(dest: Rect, size: Size): FrameView {
  const s = dest.width / size.width;
  return { x: -dest.x / s, y: -dest.y / s, width: size.width / s, height: size.height / s };
}

/** A frame point moved the way the stage moves the speaker into `dest`. */
export function stagePoint(at: { dest: Rect; size: Size }, point: Point): Point {
  const s = at.dest.width / at.size.width;
  return { x: at.dest.x + point.x * s, y: at.dest.y + point.y * s };
}

/** Hair above the face box, as a share of the face's height. */
const HAIR = 0.45;

/** The top of the speaker's head on the stage, frame pixels; undefined without a face. */
export function stageHeadTop(dest: Rect, size: Size, face: StageFace | undefined) {
  if (face === undefined) return undefined;
  const s = dest.width / size.width;
  return dest.y + (face.top - HAIR * (face.bottom - face.top)) * s;
}

/** A stage starts this early, or right after the stage before it. */
const LEAD_MS = 200;
/**
 * It holds this long after its last word, unless the next stage starts first: as long as a viz
 * card holds, so the card never outlasts its stage onto the camera frame.
 */
const HOLD_MS = 800;

/** Words' output windows → stage windows: a little lead and hold, never into the next stage. */
export function stageWindows(words: readonly TimeRange[]): TimeRange[] {
  const order = words.map((w, i) => ({ w, i })).sort((a, b) => a.w.startMs - b.w.startMs);
  const out: TimeRange[] = [...words];
  let prevEnd = 0;
  order.forEach(({ w, i }, k) => {
    const next = order[k + 1]?.w;
    const startMs = Math.min(w.startMs, Math.max(w.startMs - LEAD_MS, prevEnd));
    const endMs = Math.max(w.endMs, Math.min(w.endMs + HOLD_MS, next?.startMs ?? Infinity));
    out[i] = { startMs, endMs };
    prevEnd = endMs;
  });
  return out;
}

/** A picture on screen somewhere in the reel, a candidate backdrop for stages. */
export interface StagePicture {
  readonly path: string;
  readonly window: TimeRange;
}

const distance = (a: TimeRange, b: TimeRange) =>
  Math.max(0, a.startMs - b.endMs, b.startMs - a.endMs);

/** The picture nearest the stage in time (an earlier one wins a tie); undefined for none. */
export function nearestPicture(
  window: TimeRange,
  pictures: readonly StagePicture[],
): string | undefined {
  let best: { path: string; gap: number; at: number } | undefined;
  for (const picture of pictures) {
    const gap = distance(window, picture.window);
    const at = picture.window.startMs;
    if (best === undefined || gap < best.gap || (gap === best.gap && at < best.at))
      best = { path: picture.path, gap, at };
  }
  return best?.path;
}
