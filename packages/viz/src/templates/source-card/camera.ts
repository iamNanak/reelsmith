import type { ImageCover } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FractionBox } from './slots.schema.js';

export type Size = { width: number; height: number };
type Point = { x: number; y: number };
/** The card on screen plus the pixel size of the screenshot it shows. */
export type Frame = { card: Box; image: Size };

const MAX_ZOOM = 3;
const FILL_WIDTH = 0.9;
const FILL_HEIGHT = 0.7;
const MAX_CARD_SHARE = 0.8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const DECODE_MAX_SIDE = 2160;
const DECODE_MAX_LONG_SIDE = 16384;

/**
 * The size render decodes a picture to. Mirrors `decodeScale` in render's
 * packages/render/src/adapters/fs-image-source.adapter.ts: long side to 2160 for pictures up to
 * 2:1, else the short side kept up to 1080 with the long side capped at 16 384. Keep them in step.
 */
export function decodedSize(image: Size): Size {
  const long = Math.max(image.width, image.height);
  const short = Math.min(image.width, image.height);
  const scale = Math.min(
    1,
    Math.max(DECODE_MAX_SIDE / long, DECODE_MAX_SIDE / 2 / short),
    DECODE_MAX_LONG_SIDE / long,
  );
  return {
    width: Math.max(1, Math.round(image.width * scale)),
    height: Math.max(1, Math.round(image.height * scale)),
  };
}

/** Scale that makes the picture cover the card (CSS `object-fit: cover`), before any zoom. */
function baseScale(card: Box, image: Size): number {
  return Math.max(card.width / image.width, card.height / image.height);
}

/** The card for a screenshot: full width, as tall as the page needs up to 80% of `area`, centred. */
export function cardBox(area: Box, image: Size): Box {
  const height = Math.min(area.height * MAX_CARD_SHARE, (area.width * image.height) / image.width);
  return { x: area.x, y: area.y + (area.height - height) / 2, width: area.width, height };
}

/** Zoom that fills 90% of the card width with `region`, keeping it within 70% of the card height. */
export function fitZoom(card: Box, image: Size, region: FractionBox): number {
  const s0 = baseScale(card, image);
  const byWidth = (FILL_WIDTH * card.width) / (region.width * image.width * s0);
  const byHeight = (FILL_HEIGHT * card.height) / (region.height * image.height * s0);
  const zoom = Math.min(byWidth, byHeight);
  return clamp(Number.isFinite(zoom) ? zoom : 1, 1, MAX_ZOOM);
}

function place(focus: number, size: number, crop: number): number {
  const room = size - crop;
  if (room <= 0) return 0.5;
  return clamp(focus * size - crop / 2, 0, room) / room;
}

/** The cover that puts image point `focus` (fractions) at the card centre without leaving the picture. */
export function coverFor({ card, image }: Frame, focus: Point, wanted: number): ImageCover {
  // Render's image-cover never zooms out past the cover crop; agree with it.
  const zoom = Math.max(1, wanted);
  const s = baseScale(card, image) * zoom;
  return {
    zoom,
    x: place(focus.x, image.width, card.width / s),
    y: place(focus.y, image.height, card.height / s),
  };
}

/** Where an image point (in image px) lands on screen for `cover`. */
export function toScreen({ card, image }: Frame, cover: ImageCover, point: Point): Point {
  const s = baseScale(card, image) * cover.zoom;
  const ox = cover.x * (image.width - card.width / s);
  const oy = cover.y * (image.height - card.height / s);
  return { x: card.x + (point.x - ox) * s, y: card.y + (point.y - oy) * s };
}
