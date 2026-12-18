import type { CanvasSize } from '@reelsmith/schema';
import type { DisplayList } from '../domain/display-list.js';
import { ease } from '../domain/easing.js';
import type { EmojiPop } from '../domain/emoji-moments.js';
import {
  motionTiming,
  type EmojiPopTiming,
  type MotionIntensity,
} from '../domain/motion-timing.js';
import { boxesOverlap, captionGapPx, safeBox, type Box } from '../domain/safe-area.js';
import { growBox } from '../domain/speaker-room.js';

const NORMAL = motionTiming('emoji-pop');
/** At normal intensity: how long one pop is on screen, its pop-in (with overshoot) and fade-out. */
export const EMOJI_POP_MS = NORMAL.lifeMs;
export const EMOJI_IN_MS = NORMAL.inMs;
export const EMOJI_OUT_MS = NORMAL.outMs;
/** Emoji side as a share of the frame's shorter side. */
const SIZE_SHARE = 0.15;

/** What render passes to draw one emoji pop at one output time. */
export interface EmojiFrameRequest {
  readonly pop: EmojiPop;
  readonly atMs: number;
  readonly size: CanvasSize;
  /** Where the captions on screen sit; the emoji goes just above them. Absent: the lower third. */
  readonly captionBox?: Box;
  /** The speaker's head (face plus hair room) while it shows: the row above the captions keeps clear of it. */
  readonly faceBox?: Box;
  /** The face itself (eyes and mouth): a pop beside the head or on the shoulders keeps clear of it. */
  readonly faceCore?: Box;
  /** Output ms it must be gone by (the next pop); it fades out before. */
  readonly exitByMs?: number;
  /**
   * The caption line holding the pop's word (frame px, with its pill or plate pad): the emoji
   * sits at that line's end, as tall as the line. Absent: the usual spots above the captions.
   */
  readonly beside?: Box;
  /** The shared motion table's intensity; normal when absent. */
  readonly intensity?: MotionIntensity;
}

/** Output ms the pop draws anything, given when it must be gone. */
export function emojiPopRange(
  pop: EmojiPop,
  exitByMs?: number,
  timing: EmojiPopTiming = NORMAL,
): { startMs: number; endMs: number } {
  const endMs = Math.min(pop.atMs + timing.lifeMs, exitByMs ?? Number.POSITIVE_INFINITY);
  return { startMs: pop.atMs, endMs: Math.max(pop.atMs, endMs) };
}

/** Scale (with a quick overshoot, then 1) and opacity for `localMs` into a pop that lasts `durationMs`. */
export function popMotion(
  localMs: number,
  durationMs: number,
  timing: EmojiPopTiming = NORMAL,
): { scale: number; opacity: number } {
  const { inMs, outMs, startScale } = timing;
  const grow = startScale + (1 - startScale) * ease(timing.grow, localMs / inMs);
  const exitStart = Math.max(inMs, durationMs - outMs);
  const exit = ease(timing.exit, (localMs - exitStart) / outMs);
  const opacity = Math.min(ease(timing.enter, localMs / (inMs * 0.5)), 1 - exit);
  return { scale: grow * (1 - timing.exitShrink * exit), opacity };
}

/** Square spots for the emoji at full size, best first: above the captions centre, right, left, safe edges. */
function spots(req: EmojiFrameRequest, side: number): Box[] {
  const { size, captionBox } = req;
  const safe = safeBox(size);
  const gap = Math.round(captionGapPx(size) * 0.5);
  const above =
    captionBox === undefined ? Math.round(size.height * 0.62) : captionBox.y - gap - side;
  const left = captionBox === undefined ? safe.x : Math.max(safe.x, captionBox.x);
  const right =
    captionBox === undefined
      ? safe.x + safe.width
      : Math.min(safe.x + safe.width, captionBox.x + captionBox.width);
  const edges = [safe.x + safe.width - side, safe.x];
  const xs = [Math.round(size.width / 2 - side / 2), right - side, left, ...edges];
  return xs.map((x) => ({ x, y: above, width: side, height: side })).filter((box) => box.y >= 0);
}

/** Room kept between the emoji and the head box (which already has hair and chin room). */
const FACE_MARGIN_SHARE = 0.015;
/** A fallback spot by the head no smaller than this share of the shorter side. */
const MIN_SHARE = 0.1;

/** The biggest square up to `most` in `room`, centred on `centreX` and the room's middle. */
function squareIn(room: Box, most: number, centreX: number): Box | undefined {
  const side = Math.floor(Math.min(most, room.width, room.height));
  if (side <= 0) return undefined;
  const x = Math.min(Math.max(Math.round(centreX - side / 2), room.x), room.x + room.width - side);
  const y = Math.round(room.y + (room.height - side) / 2);
  return { x, y, width: side, height: side };
}

/**
 * Close framing leaves no room above the captions: then beside the head (left or right of
 * the face box) or over the shoulders below it, always above the caption text. The biggest
 * square wins, up to the usual size (the row above the captions is blocked only when the
 * room below the chin is under it); none under MIN_SHARE of the frame.
 */
function besideHead(req: EmojiFrameRequest, face: Box): Box | undefined {
  const { size, captionBox } = req;
  const short = Math.min(size.width, size.height);
  const safe = safeBox(size);
  const floor = (captionBox?.y ?? safe.y + safe.height) - Math.round(captionGapPx(size) * 0.5);
  const top = Math.max(safe.y, face.y);
  const faceRight = face.x + face.width;
  const rooms = [
    {
      room: { x: safe.x, y: top, width: face.x - safe.x, height: floor - top },
      centre: face.x / 2,
    },
    {
      room: { x: faceRight, y: top, width: safe.x + safe.width - faceRight, height: floor - top },
      centre: (faceRight + safe.x + safe.width) / 2,
    },
    {
      room: {
        x: safe.x,
        y: face.y + face.height,
        width: safe.width,
        height: floor - face.y - face.height,
      },
      centre: face.x + face.width / 2,
    },
  ];
  const squares = rooms.flatMap(
    ({ room, centre }) => squareIn(room, short * SIZE_SHARE, centre) ?? [],
  );
  const best = squares.sort((a, b) => b.width - a.width)[0];
  return best !== undefined && best.width >= short * MIN_SHARE ? best : undefined;
}

/** Share of the line height kept between the line's end and the emoji. */
const BESIDE_GAP_SHARE = 0.25;

/**
 * The line-height square at the end of the `beside` line: right of it, else left, inside the
 * safe box and clear of the face itself. At the line's end, never after a mid-line word, so
 * it covers no other word.
 */
function besideLine(req: EmojiFrameRequest, line: Box, face: Box | undefined): Box | undefined {
  const safe = safeBox(req.size);
  const side = line.height;
  const gap = Math.round(BESIDE_GAP_SHARE * side);
  const xs = [line.x + line.width + gap, line.x - gap - side];
  return xs
    .map((x) => ({ x, y: line.y, width: side, height: side }))
    .find(
      (box) =>
        box.x >= safe.x &&
        box.x + box.width <= safe.x + safe.width &&
        box.y >= safe.y &&
        box.y + box.height <= safe.y + safe.height &&
        (face === undefined || !boxesOverlap(box, face)),
    );
}

/**
 * Where the pop sits: beside its caption line when asked and there is room, else the first
 * spot clear of the face, else room by the head; undefined when none.
 */
export function emojiSpot(req: EmojiFrameRequest): Box | undefined {
  const short = Math.min(req.size.width, req.size.height);
  const side = Math.round(short * SIZE_SHARE);
  const margin = Math.round(short * FACE_MARGIN_SHARE);
  const core = req.faceCore === undefined ? undefined : growBox(req.faceCore, margin);
  const line = req.beside === undefined ? undefined : besideLine(req, req.beside, core);
  if (line !== undefined) return line;
  const face = req.faceBox === undefined ? undefined : growBox(req.faceBox, margin);
  const above = spots(req, side).find((box) => face === undefined || !boxesOverlap(box, face));
  if (above !== undefined || face === undefined) return above;
  return besideHead(req, core ?? face);
}

/**
 * The emoji pop visual template: one image that pops in with a quick scale overshoot, holds
 * and fades, above the captions (or beside the head, or over the shoulders) and never over the face. Pure. Off its time it is empty; with
 * no face-clear spot it is empty and marked `noRoom`.
 */
export function emojiPopFrame(req: EmojiFrameRequest): DisplayList {
  const timing = motionTiming('emoji-pop', req.intensity);
  const range = emojiPopRange(req.pop, req.exitByMs, timing);
  if (req.atMs < range.startMs || req.atMs >= range.endMs) return { items: [] };
  const spot = emojiSpot(req);
  if (spot === undefined) return { items: [], noRoom: true };
  const life = range.endMs - range.startMs;
  const { scale, opacity } = popMotion(req.atMs - range.startMs, life, timing);
  const side = spot.width * scale;
  const x = spot.x + (spot.width - side) / 2;
  const y = spot.y + (spot.height - side) / 2;
  const ref = `emoji:${req.pop.emoji}`;
  return { items: [{ kind: 'image', ref, x, y, width: side, height: side, opacity }] };
}
