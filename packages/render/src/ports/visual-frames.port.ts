import type { CanvasSize, TimeRange, TimelineWord, Visual } from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';

/**
 * The viz → render handoff from decision 0007. @reelsmith/viz turns a Visual, a theme and the
 * output time into a display list for one frame; render only paints it. Until viz exports
 * these types, render codes against this local port of the same shape, and the composition
 * root passes viz's frame function in as `VisualFrameFn`.
 */

/** Colours a style themes; viz names them, render resolves them. */
export type ThemeToken = 'accent' | 'neutral' | 'text' | 'background' | 'win' | 'lose';

/** A theme token or a literal `#rrggbbaa` (`#rrggbb` is read as opaque). */
export type DisplayColor = ThemeToken | `#${string}`;

/**
 * Where an item is drawn: moved by dx/dy, then scaled about (originX, originY). Mirrors viz's
 * ItemTransform; a scale of 0 or less draws nothing.
 */
export interface ItemTransform {
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly dx?: number;
  readonly dy?: number;
}

/** A straight two-colour fill across a rect, at `angleDeg` (0 runs left to right). */
export interface RectGradient {
  readonly from: DisplayColor;
  readonly to: DisplayColor;
  readonly angleDeg: number;
}

/** Every item may fade: 0–1, multiplied into its paint alpha (default 1), and may be transformed. */
interface Fades {
  readonly opacity?: number;
  readonly transform?: ItemTransform;
}

export interface DisplayRect extends Fades {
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
  /** How corners are joined. Missing means CanvasKit's default (miter). */
  readonly join?: 'miter' | 'round' | 'bevel';
}

export interface DisplayPath extends Fades {
  readonly kind: 'path';
  /** SVG path data, in canvas pixels. */
  readonly d: string;
  readonly fill?: DisplayColor;
  readonly stroke?: DisplayStroke;
  /** Draw only this part of the path, as fractions of its length (a line drawing itself on). */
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

export interface DisplayText extends Fades {
  readonly kind: 'text';
  readonly text: string;
  /** The anchor point `align` refers to. */
  readonly x: number;
  /** The top of the line box. */
  readonly y: number;
  readonly font: DisplayFont;
  readonly align: 'left' | 'center' | 'right';
  readonly color: DisplayColor;
  /** Boxes drawn behind parts of the line, measured on the real font. */
  readonly highlights?: readonly TextHighlight[];
}

/** Fill the box with a crop of the picture (`image-cover.ts`); without it the picture is stretched. */
export interface ImageCover {
  /** 1 or more: how much tighter than the plain cover crop. */
  readonly zoom: number;
  /** Where the crop sits in the room left over, 0 (left, top) to 1 (right, bottom). */
  readonly x: number;
  readonly y: number;
}

export interface DisplayImage extends Fades {
  readonly kind: 'image';
  /** Looked up through the render's ImageSource. */
  readonly ref: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cover?: ImageCover;
  /** `contain`: draw the whole picture, aspect kept, centred in the box. Ignored with `cover`. */
  readonly fit?: 'contain';
  /** `ref` is a video clip: draw its frame at this time (ms from the clip's start). */
  readonly frameMs?: number;
  /** Rounded clip of the picture, in px. */
  readonly radius?: number;
}

export type DisplayItem = DisplayRect | DisplayPath | DisplayText | DisplayImage;

/** One frame of one visual, painted in order. No items: nothing shows this frame. */
export interface DisplayList {
  readonly items: readonly DisplayItem[];
  /** A behind-speaker visual placed clear of the face but not the body: draw it in front. */
  readonly inFront?: boolean;
  /** No room clear of the face kept the visual readable: nothing drawn; show it as a split. */
  readonly noRoom?: boolean;
}

export interface ThemeFont {
  readonly family: string;
  readonly weight: number;
}

/** A resolved theme: every token as `#rrggbbaa`. */
export interface Theme {
  readonly id: string;
  readonly colors: Readonly<Record<ThemeToken, string>>;
  /** Fonts viz should ask for; viz has its own defaults when absent. */
  readonly fonts?: { readonly display?: ThemeFont; readonly body?: ThemeFont };
}

/** The reel-wide way visuals enter (style slot `motion.family`); mirrors viz's MotionFamily. */
export type MotionFamily = 'pop' | 'slide' | 'type';

export interface VisualFrameRequest {
  readonly visual: Visual;
  readonly theme: Theme;
  /** The output canvas, from `canvasSize()`; display lists are in its pixels. */
  readonly size: CanvasSize;
  /** Output time of this frame, ms from the start of the reel. */
  readonly atMs: number;
  /** The visual's anchored words in output time (`resolveAnchor`). */
  readonly window: TimeRange;
  /** The kept timeline words inside the anchor. */
  readonly words?: readonly TimelineWord[];
  /** Output ms the visual must be gone by: the next visual's window start. */
  readonly exitByMs?: number;
  /**
   * Where captions sit on this canvas (every caption page's box, together), in canvas pixels;
   * absent when the reel has no captions. viz keeps visuals clear of it.
   */
  readonly captionBox?: Rect;
  /** Where the speaker is while this visual shows; viz places behind-speaker visuals clear of it. */
  readonly speakerBoxes?: readonly Rect[];
  /** The speaker's head; viz never covers it. */
  readonly faceBox?: Rect;
  /** The reel's motion family; absent gives today's gentle rise and fade. */
  readonly family?: MotionFamily;
  /** Output ms of the music's beats, sorted; viz lands the entrance and actions on them. */
  readonly beatsMs?: readonly number[];
}

/** viz's pure frame function. */
export type VisualFrameFn = (request: VisualFrameRequest) => DisplayList;
