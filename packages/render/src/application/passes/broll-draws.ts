import { containRect, coverSource, moved } from '../../domain/broll-layout.js';
import { fullWidthRect, letterboxTrim } from '../../domain/broll-run.js';
import { BROLL_MAX_UPSCALE } from '@reelsmith/schema';
import type { BrollMotionValues } from '../../domain/broll-style-types.js';
import { parseHexColor } from '../../domain/display-color.js';
import type { Rect, Size } from '../../domain/geometry.js';
import type { ImageDraw, RgbaImage } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';

/**
 * The compositor calls for one B-roll on one frame (decision 0014): the dim of the footage
 * (card), what fills the box under the picture, then the picture itself, moved by the
 * transition. Pure: the 1×1 fills come from the caller (one set per pass).
 */

/** One pixel of a colour, stretched over a rect: the dim and the solid fills. */
function pixel(rgba: readonly [number, number, number, number]): RgbaImage {
  return { width: 1, height: 1, data: Uint8Array.from(rgba) };
}

/** The 1×1 fills one pass draws, each made once so the surface uploads each once. */
export interface BrollFills {
  readonly black: RgbaImage;
  readonly white: RgbaImage;
  /** A fill of `color` (`#rrggbb`); black for a colour it cannot read. */
  of(color: string): RgbaImage;
}

export function createBrollFills(): BrollFills {
  const black = pixel([0, 0, 0, 255]);
  const white = pixel([255, 255, 255, 255]);
  const made = new Map<string, RgbaImage>();
  return {
    black,
    white,
    of(color) {
      const hit = made.get(color);
      if (hit !== undefined) return hit;
      const rgba = parseHexColor(color);
      const fill = rgba === undefined ? black : pixel(rgba);
      made.set(color, fill);
      return fill;
    },
  };
}

export interface BrollDrawInput {
  readonly placed: PlacedBroll;
  readonly art: BrollArt;
  readonly motion: BrollMotionValues;
  readonly frame: Size;
  readonly fills: BrollFills;
}

function frameRect(frame: Size) {
  return { x: 0, y: 0, width: frame.width, height: frame.height };
}

/** Rounded corners and the clip, when the placement has them. */
function shape(placed: PlacedBroll): Pick<ImageDraw, 'clip' | 'radiusPx'> {
  return {
    ...(placed.clip === undefined ? {} : { clip: placed.clip }),
    ...(placed.radiusPx === undefined ? {} : { radiusPx: placed.radiusPx }),
  };
}

/**
 * What fills the box under the picture. Black and the card fill only matter where the picture
 * is see-through (a transparent PNG), so an opaque picture skips them: drawn under a fading
 * picture they would darken or flash the footage. The fit backdrop always covers the frame.
 */
/** Clip art changes every frame: one reused upload per item (and one for its backdrop). */
function reuse(input: BrollDrawInput, suffix = ''): Pick<ImageDraw, 'reuseKey'> {
  return input.art.clip === true ? { reuseKey: `${input.placed.item.id}${suffix}` } : {};
}

function backdropDraw(input: BrollDrawInput): ImageDraw | undefined {
  const { placed, art, motion } = input;
  if (placed.backdrop === 'blur') {
    if (art.backdrop === undefined) return undefined;
    const dest = frameRect(input.frame);
    return { image: art.backdrop, dest, opacity: motion.opacity, ...reuse(input, ':backdrop') };
  }
  // The sequence's white page always covers the frame: a trimmed picture leaves bands round it.
  if (placed.backdrop === 'white') {
    return { image: input.fills.white, dest: frameRect(input.frame), opacity: motion.opacity };
  }
  if (placed.backdrop === 'none' || !art.picture.hasAlpha) return undefined;
  const { fills } = input;
  const image =
    placed.backdrop === 'card' ? fills.of(placed.border?.color ?? '#000000') : fills.black;
  const dest = moved(placed.box, motion);
  return { image, dest, opacity: motion.opacity, ...shape(placed) };
}

const trims = new WeakMap<RgbaImage, Rect>();

/** The letterbox trim, worked out once per decoded picture. */
function trimOf(image: RgbaImage): Rect {
  const hit = trims.get(image);
  if (hit !== undefined) return hit;
  const trim = letterboxTrim(image);
  trims.set(image, trim);
  return trim;
}

function pictureDraw(input: BrollDrawInput): ImageDraw {
  const { placed, art, motion } = input;
  const { image } = art.picture;
  const at = moved(placed.box, motion);
  const border = placed.border === undefined ? {} : { border: placed.border };
  const common = { image, opacity: motion.opacity, ...shape(placed), ...border, ...reuse(input) };
  if (placed.mode === 'contain') return { ...common, dest: containRect(image, at) };
  if (placed.mode === 'full-width') {
    const src = trimOf(image);
    return { ...common, src, dest: fullWidthRect(at, src, BROLL_MAX_UPSCALE) };
  }
  const src = coverSource(image, placed.box, placed.item.focus);
  return { ...common, src, dest: at };
}

/** The draws in paint order: dim, backdrop, picture. */
export function brollDraws(input: BrollDrawInput): ImageDraw[] {
  const { placed, motion } = input;
  const draws: ImageDraw[] = [];
  if (placed.dimOpacity !== undefined && placed.dimOpacity > 0) {
    const opacity = placed.dimOpacity * motion.opacity;
    draws.push({ image: input.fills.black, dest: frameRect(input.frame), opacity });
  }
  const backdrop = backdropDraw(input);
  if (backdrop !== undefined) draws.push(backdrop);
  draws.push(pictureDraw(input));
  return draws;
}
