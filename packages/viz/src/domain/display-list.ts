/**
 * The display list: what viz hands to render for one frame. Render paints the items in order;
 * viz never draws pixels. All coordinates are output-canvas pixels for the `CanvasSize` the
 * frame was built for (see `canvasSize()` in @reelsmith/schema).
 */

/** Colours that render resolves from the active reel style. */
export type ThemeToken = 'accent' | 'neutral' | 'text' | 'background' | 'win' | 'lose';

/** A theme token or a literal colour written as `#rrggbbaa`. */
export type DisplayColor = ThemeToken | `#${string}`;

/**
 * Drawn as translate(dx, dy), then scale about (originX, originY), all in canvas px. Missing
 * means the item is drawn where its own fields place it.
 */
export interface ItemTransform {
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly dx?: number;
  readonly dy?: number;
}

interface ItemBase {
  /** 0..1, multiplied into the paint alpha. Missing means 1. */
  readonly opacity?: number;
  readonly transform?: ItemTransform;
}

/** A straight two-colour fill across a rect, at `angleDeg` (0 runs left to right). */
export interface RectGradient {
  readonly from: DisplayColor;
  readonly to: DisplayColor;
  readonly angleDeg: number;
}

export interface DisplayRect extends ItemBase {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: DisplayColor;
  /** Corner radius in px. */
  readonly radius?: number;
  /** When set it replaces `fill` for painting; `fill` stays as the fallback. */
  readonly gradient?: RectGradient;
}

export interface DisplayStroke {
  readonly color: DisplayColor;
  readonly widthPx: number;
  readonly cap?: 'butt' | 'round' | 'square';
  /** How corners are joined. Missing means the painter's default (miter). */
  readonly join?: 'miter' | 'round' | 'bevel';
}

export interface DisplayPath extends ItemBase {
  readonly kind: 'path';
  /** SVG path data in canvas px. */
  readonly d: string;
  readonly fill?: DisplayColor;
  readonly stroke?: DisplayStroke;
  /** Part of the path length to draw, as fractions 0..1 from its start. Missing means all. */
  readonly trim?: { readonly start: number; readonly end: number };
}

export interface DisplayFont {
  readonly family: string;
  readonly weight: number;
  readonly sizePx: number;
}

/**
 * A marker box behind chars [from, to) of a text line (UTF-16 offsets). A fractional `to` ends
 * inside that char, so a box can grow across a word as it is read.
 */
export interface TextHighlight {
  readonly from: number;
  readonly to: number;
  readonly fill: DisplayColor;
}

export interface DisplayText extends ItemBase {
  readonly kind: 'text';
  /** One line; viz wraps text itself. */
  readonly text: string;
  /** x is where `align` applies; y is the TOP of the line box (one sizePx tall). */
  readonly x: number;
  readonly y: number;
  readonly font: DisplayFont;
  readonly align: 'left' | 'center' | 'right';
  readonly color: DisplayColor;
  /** Boxes drawn behind parts of the line, measured on the real font. */
  readonly highlights?: readonly TextHighlight[];
}

/**
 * Fill the box with the picture's middle, cropped to the box's shape (CSS `object-fit: cover`),
 * then crop further by `zoom`. `x` and `y` place that crop in the room left over: 0 is the
 * left (top) edge, 0.5 the middle, 1 the right (bottom) edge, so a pan never leaves the picture.
 */
export interface ImageCover {
  /** 1 or more: 1.15 shows the middle 87% of the cover crop. */
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export interface DisplayImage extends ItemBase {
  readonly kind: 'image';
  /** Image reference from the visual's data (a path or asset id); render resolves it. */
  readonly ref: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Crop to fill the box instead of stretching the whole picture into it. */
  readonly cover?: ImageCover;
  /** `contain`: draw the whole picture, aspect kept, centred in the box. Ignored with `cover`. */
  readonly fit?: 'contain';
  /** `ref` is a video: show its frame at this time, in ms from the clip's start. */
  readonly frameMs?: number;
  /** Rounded clip of the picture, in px. */
  readonly radius?: number;
}

export type DisplayItem = DisplayRect | DisplayPath | DisplayText | DisplayImage;

/** One frame of one visual. Empty `items` means nothing is on screen this frame. */
export interface DisplayList {
  readonly items: readonly DisplayItem[];
  /**
   * Set on a behind-speaker visual placed clear of the face but not of the body: render draws
   * it in front of the speaker (and warns), so it stays readable.
   */
  readonly inFront?: boolean;
  /**
   * No room clear of the face kept the visual readable, so nothing is drawn: render shows it
   * as a split (full-screen where the canvas cannot split) instead, and warns.
   */
  readonly noRoom?: boolean;
}

const THEME_TOKENS: readonly string[] = ['accent', 'neutral', 'text', 'background', 'win', 'lose'];
const HEX_COLOR = /^#[0-9a-fA-F]{8}$/;

/** True for a theme token or a `#rrggbbaa` colour. */
export function isDisplayColor(value: string): value is DisplayColor {
  return THEME_TOKENS.includes(value) || HEX_COLOR.test(value);
}

/** Returns the item with its opacity multiplied by `factor`. */
export function fadeItem(item: DisplayItem, factor: number): DisplayItem {
  if (factor >= 1) return item;
  return { ...item, opacity: (item.opacity ?? 1) * Math.max(0, factor) };
}
