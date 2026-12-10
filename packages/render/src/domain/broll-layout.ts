import type { Canvas } from '@reelsmith/schema';
import type { BrollCardLook, BrollMotionValues, BrollOverlayLook } from './broll-style-types.js';
import { scaled, type FrameLayout } from './frame-layout.js';
import type { Rect, Size } from './geometry.js';

interface Point {
  readonly x: number;
  readonly y: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** The part of the image that fills `box` (cover), centred on `focus` and kept inside the image. */
export function coverSource(image: Size, box: Size, focus: Point = { x: 0.5, y: 0.5 }): Rect {
  const scale = Math.max(box.width / image.width, box.height / image.height);
  const width = Math.min(image.width, box.width / scale);
  const height = Math.min(image.height, box.height / scale);
  return {
    x: clamp(focus.x * image.width - width / 2, 0, image.width - width),
    y: clamp(focus.y * image.height - height / 2, 0, image.height - height),
    width,
    height,
  };
}

/** The whole image, fitted inside `box` keeping its shape, centred. */
export function containRect(image: Size, box: Rect): Rect {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

/** Box pixels per image pixel; above 1 means the picture is blown up. */
export function enlargement(image: Size, box: Size, mode: 'cover' | 'contain'): number {
  const across = box.width / image.width;
  const down = box.height / image.height;
  return mode === 'cover' ? Math.max(across, down) : Math.min(across, down);
}

function captionGap(layout: FrameLayout): number {
  return Math.round(layout.minTextPx / 2);
}

/** The card for this canvas: its own design box, else the 9:16 one, fitted into the free safe area. */
export function cardBox(input: {
  layout: FrameLayout;
  canvas: Canvas;
  card: BrollCardLook;
  captionBox?: Rect;
}): Rect {
  const { layout, canvas, card, captionBox } = input;
  const design = card.boxes[canvas] ?? card.boxes['9:16'] ?? { widthPx: 864, heightPx: 1080 };
  const safe = layout.safeBox;
  const top = safe.y;
  const safeBottom = safe.y + safe.height;
  const above =
    captionBox === undefined ? safeBottom : Math.min(safeBottom, captionBox.y - captionGap(layout));
  const bottom = above - top < safe.height / 4 ? safeBottom : above;
  const room = { width: safe.width, height: bottom - top };
  const wanted = { width: scaled(layout, design.widthPx), height: scaled(layout, design.heightPx) };
  const shrink = Math.min(1, room.width / wanted.width, room.height / wanted.height);
  const width = Math.round(wanted.width * shrink);
  const height = Math.round(wanted.height * shrink);
  return {
    x: Math.round(safe.x + (safe.width - width) / 2),
    y: Math.round(top + (room.height - height) / 2),
    width,
    height,
  };
}

/** The two places an overlay may sit: the top corner, or just above the captions. */
export function overlayBoxes(input: {
  layout: FrameLayout;
  look: BrollOverlayLook;
  captionBox?: Rect;
}): { upper: Rect; lower: Rect } {
  const { layout, look, captionBox } = input;
  const safe = layout.safeBox;
  const margin = scaled(layout, look.marginPx);
  const wanted = { width: scaled(layout, look.widthPx), height: scaled(layout, look.heightPx) };
  const shrink = Math.min(
    1,
    (safe.width - 2 * margin) / wanted.width,
    (safe.height - 2 * margin) / wanted.height,
  );
  const width = Math.round(wanted.width * shrink);
  const height = Math.round(wanted.height * shrink);
  const x = look.align === 'left' ? safe.x + margin : safe.x + safe.width - margin - width;
  const floor = Math.min(captionBox?.y ?? Infinity, safe.y + safe.height);
  const upper = { x, y: safe.y + margin, width, height };
  const lowerY = floor - captionGap(layout) - height;
  return { upper, lower: lowerY < safe.y ? upper : { x, y: lowerY, width, height } };
}

/** Overlap area of two rectangles. */
function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The overlay box to use: a named one, or for `auto` the one the speaker leaves clearer. */
export function pickOverlayBox(
  boxes: { upper: Rect; lower: Rect },
  input: { position: 'auto' | 'upper' | 'lower'; speakers: readonly Rect[] },
): Rect {
  if (input.position === 'upper') return boxes.upper;
  if (input.position === 'lower') return boxes.lower;
  const covered = (box: Rect): number =>
    input.speakers.reduce((sum, speaker) => sum + overlap(box, speaker), 0);
  return covered(boxes.lower) < covered(boxes.upper) ? boxes.lower : boxes.upper;
}

/** The picture half of a split and which half keeps the speaker. */
export function splitBoxes(
  frame: Size,
  row: number,
  layout: 'split-top' | 'split-bottom',
): { picture: Rect; speakerHalf: 'top' | 'bottom' } {
  if (layout === 'split-top') {
    return { picture: { x: 0, y: 0, width: frame.width, height: row }, speakerHalf: 'bottom' };
  }
  return {
    picture: { x: 0, y: row, width: frame.width, height: frame.height - row },
    speakerHalf: 'top',
  };
}

/** The box under a motion: scaled about its centre, then shifted by a share of its own size. */
export function moved(box: Rect, motion: BrollMotionValues): Rect {
  const width = box.width * motion.scale;
  const height = box.height * motion.scale;
  return {
    x: box.x + (box.width - width) / 2 + (motion.xPct / 100) * box.width,
    y: box.y + (box.height - height) / 2 + (motion.yPct / 100) * box.height,
    width,
    height,
  };
}
