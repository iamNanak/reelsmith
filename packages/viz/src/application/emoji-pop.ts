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
  /** The speaker's head while it shows: never covered. */
  readonly faceBox?: Box;
  /** Output ms it must be gone by (the next pop); it fades out before. */
  readonly exitByMs?: number;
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
