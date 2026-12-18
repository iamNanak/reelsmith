import type { DisplayItem } from '../domain/display-list.js';
import { itemBox } from '../domain/item-box.js';
import {
  boxContains,
  boxesOverlap,
  captionGapPx,
  contentBox,
  insetBox,
  minTextPx,
  plateBox,
  safeBox,
  visualArea,
  type Box,
} from '../domain/safe-area.js';
import { growBox, roomAroundFaces, roomBeside } from '../domain/speaker-room.js';
import type { VisualTemplate } from '../domain/template.js';
import { frameContext, SETTLED, type VisualFrameRequest } from './frame-context.js';

/**
 * Where a lower-plate or behind-speaker visual goes when render says where the speaker is:
 * a box (and plate) clear of the face, or no room at all.
 */
export type SpeakerPlacement =
  | {
      readonly box: Box;
      /** The lower-plate's plate, moved with its content. */
      readonly plate?: Box;
      /** Clear of the face but not the body: draw it in front of the speaker. */
      readonly inFront: boolean;
    }
  | { readonly noRoom: true };

/** Room narrower than this share of the safe box is not tried. */
const MIN_WIDTH_SHARE = 0.3;

interface Settled {
  readonly items: readonly DisplayItem[];
  /** It reported no problem and stayed inside the box. */
  readonly fits: boolean;
}

/** The settled frame laid out in `box`. */
function settledIn(template: VisualTemplate, request: VisualFrameRequest, box: Box): Settled {
  let problems = 0;
  const report = (): void => {
    problems += 1;
  };
  const ctx = frameContext({ request, motion: SETTLED, report, box });
  const items = template.frame(request.visual.data, ctx);
  const inside = items.every((item) => {
    const bounds = itemBox(item);
    return bounds === undefined || boxContains(box, bounds);
  });
  return { items, fits: items.length > 0 && problems === 0 && inside };
}

/** True when nothing drawn reaches a keep-out box (paths count as their whole box). */
function clearOf(items: readonly DisplayItem[], box: Box, keepOut: readonly Box[]): boolean {
  const hasPath = items.some((item) => item.kind === 'path');
  const drawn = hasPath ? [box] : items.flatMap((item) => itemBox(item) ?? []);
  return drawn.every((bounds) => !keepOut.some((speaker) => boxesOverlap(bounds, speaker)));
}

/** The part of `room` no taller than `usual`, as near its usual place as the room allows. */
function fitted(room: Box, usual: Box): Box {
  const height = Math.min(room.height, usual.height);
  const y = Math.min(Math.max(usual.y, room.y), room.y + room.height - height);
  return { ...room, y, height };
}

/** Rooms wide enough to try, largest first. */
function wideEnough(request: VisualFrameRequest, rooms: readonly Box[]): Box[] {
  const minWidth = safeBox(request.size).width * MIN_WIDTH_SHARE;
  return rooms.filter((box) => box.width >= minWidth);
}

/** The speaker's face boxes: the head render sends, else every speaker box to be safe. */
function facesOf(request: VisualFrameRequest): readonly Box[] {
  return request.faceBox === undefined ? (request.speakerBoxes ?? []) : [request.faceBox];
}

function faceRooms(request: VisualFrameRequest): Box[] {
  const { size, captionBox } = request;
  const area = visualArea(size, captionBox);
  return wideEnough(request, roomAroundFaces(area, facesOf(request), captionGapPx(size)));
}

/** A lower plate: its usual place when clear of the face, else the largest face-clear room. */
function choosePlate(
  template: VisualTemplate,
  request: VisualFrameRequest,
): SpeakerPlacement | undefined {
  const { size, captionBox } = request;
  const { layout } = request.visual;
  const usual = plateBox(layout, size, captionBox);
  if (usual === undefined) return undefined;
  const keepOut = facesOf(request).map((box) => growBox(box, captionGapPx(size)));
  if (!keepOut.some((face) => boxesOverlap(usual, face))) return undefined;
  // A top card stays at the top: over the face it has no room, and render falls back.
  if (layout === 'top-card') return { noRoom: true };
  const inset = Math.round(minTextPx(size) * 0.6);
  for (const room of faceRooms(request)) {
    const plate = fitted(room, usual);
    const box = insetBox(plate, inset);
    if (settledIn(template, request, box).fits) return { box, plate, inFront: false };
  }
  return { noRoom: true };
}

/**
 * Behind the speaker: its usual box when the speaker is clear of it, else the largest room
 * beside or above the whole speaker, else the largest room clear of the face (drawn in front).
 */
function chooseBehind(
  template: VisualTemplate,
  request: VisualFrameRequest,
): SpeakerPlacement | undefined {
  const { size, captionBox, visual } = request;
  const speakers = request.speakerBoxes ?? [];
  const gap = captionGapPx(size);
  const preferred = contentBox(visual.layout, size, captionBox);
  const usual = settledIn(template, request, preferred).items;
  if (
    clearOf(
      usual,
      preferred,
      speakers.map((box) => growBox(box, gap)),
    )
  )
    return undefined;
  const beside = wideEnough(request, roomBeside(visualArea(size, captionBox), speakers, gap));
  const behind = beside.find((candidate) => settledIn(template, request, candidate).fits);
  if (behind !== undefined) return { box: behind, inFront: false };
  const rooms = faceRooms(request).map((room) => fitted(room, preferred));
  const front = rooms.find((candidate) => settledIn(template, request, candidate).fits);
  return front === undefined ? { noRoom: true } : { box: front, inFront: true };
}

/** Placements are the same on every frame of a visual; keep the last few. */
const cache = new Map<string, SpeakerPlacement | undefined>();
const CACHE_SIZE = 32;

function placementFor(template: VisualTemplate, request: VisualFrameRequest) {
  const { layout } = request.visual;
  return layout === 'lower-plate' || layout === 'top-card'
    ? choosePlate(template, request)
    : chooseBehind(template, request);
}

/**
 * Where a lower-plate, top-card or behind-speaker visual goes so it never covers the face (and a
 * behind-speaker one is not hidden by the speaker): undefined keeps its usual layout, which
 * is also the answer for other layouts or when render does not say where the speaker is.
 * `noRoom` means no face-clear room keeps it readable, so nothing should be drawn there.
 */
export function speakerPlacement(
  template: VisualTemplate,
  request: VisualFrameRequest,
): SpeakerPlacement | undefined {
  const { layout } = request.visual;
  if (layout !== 'behind-speaker' && layout !== 'lower-plate' && layout !== 'top-card') {
    return undefined;
  }
  if (facesOf(request).length === 0) return undefined;
  const { visual, theme, size, captionBox, speakerBoxes, faceBox } = request;
  const key = JSON.stringify({ visual, theme, size, captionBox, speakerBoxes, faceBox });
  if (cache.has(key)) return cache.get(key);
  const placement = placementFor(template, request);
  if (cache.size >= CACHE_SIZE) cache.clear();
  cache.set(key, placement);
  return placement;
}
