import type { CanvasSize } from '@reelsmith/schema';
import { easeBackOut, easeCubicIn, easeCubicOut } from 'd3-ease';
import type { DisplayList } from '../domain/display-list.js';
import type { EmojiPop } from '../domain/emoji-moments.js';
import { boxesOverlap, captionGapPx, safeBox, type Box } from '../domain/safe-area.js';
import { growBox } from '../domain/speaker-room.js';

/** How long one pop is on screen, its pop-in (with overshoot) and its fade-out. */
export const EMOJI_POP_MS = 1400;
export const EMOJI_IN_MS = 220;
export const EMOJI_OUT_MS = 260;
/** Emoji side as a share of the frame's shorter side. */
const SIZE_SHARE = 0.15;
/** How far past full size the pop-in overshoots (d3's back easing). */
const OVERSHOOT = 2.2;
const START_SCALE = 0.3;

/** What render passes to draw one emoji pop at one output time. */
export interface EmojiFrameRequest {
  readonly pop: EmojiPop;
  readonly atMs: number;
  readonly size: CanvasSize;
  /** Where the captions on screen sit; the emoji goes just above them. Absent: the lower third. */
  readonly captionBox?: Box;
  /** The speaker's head while it shows: never covered. */
  readonly faceBox?: Box;
  /** Output ms it must be gone by (the next pop); it fades out before. */
  readonly exitByMs?: number;
}

/** Output ms the pop draws anything, given when it must be gone. */
export function emojiPopRange(
  pop: EmojiPop,
  exitByMs?: number,
): { startMs: number; endMs: number } {
  const endMs = Math.min(pop.atMs + EMOJI_POP_MS, exitByMs ?? Number.POSITIVE_INFINITY);
  return { startMs: pop.atMs, endMs: Math.max(pop.atMs, endMs) };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Scale (with a quick overshoot, then 1) and opacity for `localMs` into a pop that lasts `durationMs`. */
export function popMotion(localMs: number, durationMs: number): { scale: number; opacity: number } {
  const entry = clamp01(localMs / EMOJI_IN_MS);
  const grow = START_SCALE + (1 - START_SCALE) * easeBackOut.overshoot(OVERSHOOT)(entry);
  const exitStart = Math.max(EMOJI_IN_MS, durationMs - EMOJI_OUT_MS);
  const exit = easeCubicIn(clamp01((localMs - exitStart) / EMOJI_OUT_MS));
  const opacity = Math.min(easeCubicOut(clamp01(localMs / (EMOJI_IN_MS * 0.5))), 1 - exit);
  return { scale: grow * (1 - 0.15 * exit), opacity };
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

/** Where the pop sits: the first spot clear of the face, or undefined when none is. */
export function emojiSpot(req: EmojiFrameRequest): Box | undefined {
  const short = Math.min(req.size.width, req.size.height);
  const side = Math.round(short * SIZE_SHARE);
  const margin = Math.round(short * FACE_MARGIN_SHARE);
  const face = req.faceBox === undefined ? undefined : growBox(req.faceBox, margin);
  return spots(req, side).find((box) => face === undefined || !boxesOverlap(box, face));
}

/**
 * The emoji pop visual template: one image that pops in with a quick scale overshoot, holds
 * and fades, above the captions and never over the face. Pure. Off its time it is empty; with
 * no face-clear spot it is empty and marked `noRoom`.
 */
export function emojiPopFrame(req: EmojiFrameRequest): DisplayList {
  const range = emojiPopRange(req.pop, req.exitByMs);
  if (req.atMs < range.startMs || req.atMs >= range.endMs) return { items: [] };
  const spot = emojiSpot(req);
  if (spot === undefined) return { items: [], noRoom: true };
  const { scale, opacity } = popMotion(req.atMs - range.startMs, range.endMs - range.startMs);
  const side = spot.width * scale;
  const x = spot.x + (spot.width - side) / 2;
  const y = spot.y + (spot.height - side) / 2;
  const ref = `emoji:${req.pop.emoji}`;
  return { items: [{ kind: 'image', ref, x, y, width: side, height: side, opacity }] };
}
