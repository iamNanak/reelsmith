import { containRect, coverSource, moved } from '../../domain/broll-layout.js';
import type { BrollMotionValues } from '../../domain/broll-style-types.js';
import { parseHexColor } from '../../domain/display-color.js';
import type { Size } from '../../domain/geometry.js';
import type { ImageDraw, RgbaImage } from '../../ports/surface.port.js';
import type { BrollArt } from '../broll-art.js';
import type { PlacedBroll } from '../broll-place.js';

/**
 * The compositor calls for one B-roll on one frame (decision 0014): the dim of the footage
 * (card), what fills the box under the picture, then the picture itself, moved by the
 * transition. Pure apart from the shared 1×1 fills, which are made once so the surface uploads
 * each of them once.
 */

/** One pixel of a colour, stretched over a rect: the dim and the solid fills. */
function pixel(rgba: readonly [number, number, number, number]): RgbaImage {
  return { width: 1, height: 1, data: Uint8Array.from(rgba) };
}

const BLACK = pixel([0, 0, 0, 255]);
const fills = new Map<string, RgbaImage>([['#000000', BLACK]]);

/** A cached 1×1 fill of `color` (`#rrggbb`); black for a colour it cannot read. */
function fillOf(color: string): RgbaImage {
  const hit = fills.get(color);
  if (hit !== undefined) return hit;
  const rgba = parseHexColor(color);
  const made = rgba === undefined ? BLACK : pixel(rgba);
  fills.set(color, made);
  return made;
}

export interface BrollDrawInput {
  readonly placed: PlacedBroll;
  readonly art: BrollArt;
  readonly motion: BrollMotionValues;
  readonly frame: Size;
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
function backdropDraw(input: BrollDrawInput): ImageDraw | undefined {
  const { placed, art, motion } = input;
  if (placed.backdrop === 'blur') {
    if (art.backdrop === undefined) return undefined;
    return { image: art.backdrop, dest: frameRect(input.frame), opacity: motion.opacity };
  }
  if (placed.backdrop === 'none' || !art.picture.hasAlpha) return undefined;
  const image = placed.backdrop === 'card' ? fillOf(placed.border?.color ?? '#000000') : BLACK;
  const dest = moved(placed.box, motion);
  return { image, dest, opacity: motion.opacity, ...shape(placed) };
}

function pictureDraw(input: BrollDrawInput): ImageDraw {
  const { placed, art, motion } = input;
  const { image } = art.picture;
  const at = moved(placed.box, motion);
  const border = placed.border === undefined ? {} : { border: placed.border };
  const common = { image, opacity: motion.opacity, ...shape(placed), ...border };
  if (placed.mode === 'contain') return { ...common, dest: containRect(image, at) };
  const src = coverSource(image, placed.box, placed.item.focus);
  return { ...common, src, dest: at };
}

/** The draws in paint order: dim, backdrop, picture. */
export function brollDraws(input: BrollDrawInput): ImageDraw[] {
  const { placed, motion } = input;
  const draws: ImageDraw[] = [];
  if (placed.dimOpacity !== undefined && placed.dimOpacity > 0) {
    const opacity = placed.dimOpacity * motion.opacity;
    draws.push({ image: BLACK, dest: frameRect(input.frame), opacity });
  }
  const backdrop = backdropDraw(input);
  if (backdrop !== undefined) draws.push(backdrop);
  draws.push(pictureDraw(input));
  return draws;
}
