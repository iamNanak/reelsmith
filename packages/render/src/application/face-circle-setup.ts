import { splitActiveRange, type PlanIssue, type TimeRange } from '@reelsmith/schema';
import { faceCircleGeometry } from '@reelsmith/viz';
import type { FrameView, Rect, Size } from '../domain/geometry.js';
import type { PassContext } from './passes/layer-pass.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * A face-circle visual on one canvas: when it is on screen (the split rule, so it cuts with
 * viz's board), the circle viz drew its disc in, and the square of the frame shown inside it.
 */
export interface FaceCircleWindow {
  readonly range: TimeRange;
  /** Canvas px, from faceCircleGeometry. */
  readonly circle: Rect;
  /** Canvas px square round the face, before the camera view. */
  readonly crop: Rect;
}

/** The crop's side, in face heights, and its centre below the face top, in face heights. */
const CROP_FACES = 2.4;
const CENTRE_FACES = 0.6;
/** No face known: the side as a share of the width, centred here (shares of the frame). */
const BLIND_SIDE = 0.6;
const BLIND_CENTRE = { x: 0.5, y: 0.4 };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** A square of `side` px centred on `at`, shrunk and moved to lie inside the frame. */
function squareIn(frame: Size, at: { x: number; y: number }, side: number): Rect {
  const s = Math.min(Math.round(side), frame.width, frame.height);
  const x = clamp(Math.round(at.x - s / 2), 0, frame.width - s);
  const y = clamp(Math.round(at.y - s / 2), 0, frame.height - s);
  return { x, y, width: s, height: s };
}

function cropFor(face: Rect | undefined, frame: Size): Rect {
  if (face === undefined) {
    const at = { x: BLIND_CENTRE.x * frame.width, y: BLIND_CENTRE.y * frame.height };
    return squareIn(frame, at, BLIND_SIDE * frame.width);
  }
  const at = { x: face.x + face.width / 2, y: face.y + CENTRE_FACES * face.height };
  return squareIn(frame, at, CROP_FACES * face.height);
}

function faceUnknown(count: number): PlanIssue {
  return {
    severity: 'warning',
    code: 'FACE_CIRCLE_FACE_UNKNOWN',
    path: 'visuals',
    message: `No face track for ${String(count)} face-circle visual${count === 1 ? '' : 's'}, so the circle shows the upper middle of the frame.`,
    hint: 'Analyze the clip again with face tracking.',
  };
}

function canvasFallback(count: number): PlanIssue {
  return {
    severity: 'warning',
    code: 'FACE_CIRCLE_CANVAS_FALLBACK',
    path: 'visuals',
    message: `This canvas has no room for a board above a circle, so ${String(count)} face-circle visual${count === 1 ? ' is' : 's are'} drawn full-screen.`,
    hint: 'face-circle works on 9:16 and 4:5',
  };
}

/**
 * The face-circle windows for one canvas, once its caption box is known. A canvas too wide for
 * the layout gets none and a warning; captions in the top half get none (viz draws those
 * visuals full-screen, like a split that cannot fit).
 */
export function faceCircleWindows(
  visuals: readonly ScheduledVisual[],
  frame: Size,
  captionTopY: number | undefined,
): { windows: FaceCircleWindow[]; issues: PlanIssue[] } {
  const items = visuals.filter((item) => item.visual.layout === 'face-circle');
  if (items.length === 0) return { windows: [], issues: [] };
  if (faceCircleGeometry(frame) === undefined) {
    return { windows: [], issues: [canvasFallback(items.length)] };
  }
  const geometry = faceCircleGeometry(frame, captionTopY);
  if (geometry === undefined) return { windows: [], issues: [] };
  const windows = items
    .map((item) => ({
      range: splitActiveRange(item.window, item.exitByMs),
      circle: geometry.circle,
      crop: cropFor(item.faceBox, frame),
    }))
    .filter((win) => win.range.endMs > win.range.startMs);
  const blind = items.filter((item) => item.faceBox === undefined).length;
  return { windows, issues: blind === 0 ? [] : [faceUnknown(blind)] };
}

/** A canvas rect seen through the camera view: the frame rect it shows. */
function throughView(p: Rect, view: FrameView | undefined, frame: Size): Rect {
  if (view === undefined) return p;
  const sx = view.width / frame.width;
  const sy = view.height / frame.height;
  return { x: view.x + p.x * sx, y: view.y + p.y * sy, width: p.width * sx, height: p.height * sy };
}

/**
 * The face-circle on screen joins the context (never during a split); otherwise the context
 * is returned as it is, with no `faceCircle` key.
 */
export function faceCircleContext(
  windows: readonly FaceCircleWindow[],
  frame: Size,
  ctx: PassContext,
): PassContext {
  if (ctx.split !== undefined) return ctx;
  const { atMs } = ctx;
  const on = windows.find((w) => w.range.startMs <= atMs && atMs < w.range.endMs);
  if (on === undefined) return ctx;
  return { ...ctx, faceCircle: { circle: on.circle, src: throughView(on.crop, ctx.view, frame) } };
}
