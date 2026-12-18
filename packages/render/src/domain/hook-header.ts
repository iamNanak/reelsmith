import type { PlanIssue } from '@reelsmith/schema';
import type { Rect } from './geometry.js';

/**
 * The hook card's header (motion item #13, mockup card 13): an optional picture and an optional
 * counting number on a plate, stacked above the hook text, the picture highest. This file only
 * lays the boxes out; hook-header-frame.ts turns them into a display list per frame. Pure.
 *
 * Sizes are design px (the 1080×1920 canvas). When the room between the safe-box top and the
 * text is short, the whole header shrinks (every size and gap together) down to 0.6; below that
 * the picture goes first, then the number, each with a HOOK_HEADER_DROPPED warning. The number
 * is never drawn under `minTextPx` (77 px at 1920): it shrinks, else it is dropped.
 */
export const HEADER_IMAGE_PX = 240;
export const HEADER_NUMBER_PX = 150;
export const HEADER_PAD_X_PX = 20;
export const HEADER_PAD_Y_PX = 12;
export const HEADER_GAP_PX = 24;
export const HEADER_MIN_SCALE = 0.6;

export interface HeaderParts {
  readonly image: boolean;
  readonly count: boolean;
}

export interface HeaderInput extends HeaderParts {
  /** Top of the hook text block, design px. */
  readonly textTopY: number;
  /** Top of the safe box: the header never goes above it. */
  readonly safeTop: number;
  /** Centre x of the header (the safe box's centre). */
  readonly centreX: number;
  /** Widest the number plate may be (the safe box's width). */
  readonly maxWidth: number;
  /** Smallest the number may be drawn: `minTextPx` of the design canvas (77 at 1920). */
  readonly minTextPx: number;
  /**
   * Width of the number's widest string at a font size (`countWidth` with the real font);
   * absent = no width check here (the frame still never draws it under `minTextPx`).
   */
  readonly numberWidth?: (fontPx: number) => number;
}

/** The number's plate: its top and height; its width comes from the measured text per frame. */
export interface HeaderNumberBox {
  readonly top: number;
  readonly height: number;
  readonly fontPx: number;
  readonly padX: number;
  readonly padY: number;
  /** The number is never drawn smaller than this (shrunk to fit the width, else not drawn). */
  readonly minFontPx: number;
}

export interface HookHeaderLayout {
  /** 1 = the design sizes; never below HEADER_MIN_SCALE once fitted. */
  readonly scale: number;
  /** Top of the whole header. */
  readonly top: number;
  readonly centreX: number;
  readonly maxWidth: number;
  /** Square box for the picture. */
  readonly image?: Rect;
  readonly number?: HeaderNumberBox;
}

const plateHeight = (scale: number): number => (HEADER_NUMBER_PX + 2 * HEADER_PAD_Y_PX) * scale;
const imageSide = (scale: number): number => HEADER_IMAGE_PX * scale;

/** How tall the header is at a scale, each part with the gap below it; 0 with no parts. */
export function headerHeight(parts: HeaderParts, scale = 1): number {
  const image = parts.image ? imageSide(scale) + HEADER_GAP_PX * scale : 0;
  const number = parts.count ? plateHeight(scale) + HEADER_GAP_PX * scale : 0;
  return image + number;
}

/** The boxes, stacked upward from `textTopY − gap`; undefined when neither part is set. */
export function layoutHookHeader(
  input: HeaderInput & { readonly scale?: number },
): HookHeaderLayout | undefined {
  if (!input.image && !input.count) return undefined;
  const scale = input.scale ?? 1;
  const gap = HEADER_GAP_PX * scale;
  let bottom = input.textTopY - gap;
  let number: HeaderNumberBox | undefined;
  if (input.count) {
    const height = plateHeight(scale);
    const padX = HEADER_PAD_X_PX * scale;
    const padY = HEADER_PAD_Y_PX * scale;
    const fontPx = HEADER_NUMBER_PX * scale;
    number = { top: bottom - height, height, fontPx, padX, padY, minFontPx: input.minTextPx };
    bottom = number.top - gap;
  }
  const side = imageSide(scale);
  const image = input.image
    ? { x: input.centreX - side / 2, y: bottom - side, width: side, height: side }
    : undefined;
  const top = input.textTopY - headerHeight(input, scale);
  const { centreX, maxWidth } = input;
  return {
    scale,
    top,
    centreX,
    maxWidth,
    ...(image === undefined ? {} : { image }),
    ...(number === undefined ? {} : { number }),
  };
}

export interface HeaderFit {
  readonly layout?: HookHeaderLayout;
  readonly issues: readonly PlanIssue[];
}

const BASE_PATH = 'style.slots.hook';

const TOO_WIDE: PlanIssue = {
  severity: 'warning',
  code: 'HOOK_HEADER_DROPPED',
  path: `${BASE_PATH}.count`,
  message: "The hook's number was left out: it is too wide for the card at a readable size.",
  hint: 'The number is too wide for the card; use fewer digits or a shorter prefix/suffix.',
};

function dropped(part: 'image' | 'count'): PlanIssue {
  const what = part === 'image' ? 'picture' : 'number';
  return {
    severity: 'warning',
    code: 'HOOK_HEADER_DROPPED',
    path: `${BASE_PATH}.${part}`,
    message: `The hook's ${what} was left out: there is no room for it above the hook text.`,
    hint: `Use a shorter hook (fewer lines) to keep the ${what}.`,
  };
}

/** The scale the room allows for these parts: min(1, room / needed). */
function scaleFor(input: HeaderInput): number {
  const needed = headerHeight(input);
  const room = Math.max(0, input.textTopY - input.safeTop);
  return Math.min(1, room / needed);
}

/** Smallest scale allowed: 0.6, or higher when the number would go under `minTextPx`. */
function minScale(input: HeaderInput): number {
  const forNumber = input.count ? input.minTextPx / HEADER_NUMBER_PX : 0;
  return Math.max(HEADER_MIN_SCALE, forNumber);
}

const fits = (input: HeaderInput): boolean => scaleFor(input) >= minScale(input);

/** The fit at a scale, or nothing when no part is left. */
function fitted(input: HeaderInput, issues: readonly PlanIssue[]): HeaderFit {
  const layout = layoutHookHeader({ ...input, scale: scaleFor(input) });
  return layout === undefined ? { issues } : { layout, issues };
}

/** The number's font once shrunk to fit the plate inside `maxWidth`. */
export function fitNumberFont(box: HeaderNumberBox, maxWidth: number, widest: number): number {
  const room = maxWidth - 2 * box.padX;
  return widest > room ? (box.fontPx * room) / widest : box.fontPx;
}

/** Height only: shrink to fit, never below the minimum; drop the picture, then the number. */
function fitToRoom(input: HeaderInput): HeaderFit {
  if (fits(input)) return fitted(input, []);
  const issues: PlanIssue[] = [];
  if (input.image) {
    issues.push(dropped('image'));
    const countOnly = { ...input, image: false };
    if (!countOnly.count) return { issues };
    if (fits(countOnly)) return fitted(countOnly, issues);
  }
  issues.push(dropped('count'));
  return { issues };
}

function tooWide(input: HeaderInput, box: HeaderNumberBox): boolean {
  if (input.numberWidth === undefined) return false;
  const widest = input.numberWidth(box.fontPx);
  return fitNumberFont(box, input.maxWidth, widest) < input.minTextPx;
}

/**
 * Fits the header between the safe-box top and the text: shrink to fit, never below 0.6 (nor
 * the number under `minTextPx`); below that drop the picture, then the number. A number too
 * wide for the card at `minTextPx` is dropped too, and the picture refitted alone.
 */
export function fitHookHeader(input: HeaderInput): HeaderFit {
  if (!input.image && !input.count) return { issues: [] };
  const fit = fitToRoom(input);
  const box = fit.layout?.number;
  if (box === undefined || !tooWide(input, box)) return fit;
  const issues = [...fit.issues, TOO_WIDE];
  if (fit.layout?.image === undefined) return { issues };
  return fitted({ ...input, count: false }, issues);
}

/** Where the design canvas sits on the output frame: its origin and `designScale`. */
export interface DesignToFrame {
  readonly origin: { readonly x: number; readonly y: number };
  readonly scale: number;
}

/** The layout in output-frame pixels. */
export function headerInFrame(layout: HookHeaderLayout, to: DesignToFrame): HookHeaderLayout {
  const { origin, scale } = to;
  const y = (value: number): number => origin.y + value * scale;
  const { image, number } = layout;
  return {
    scale: layout.scale * scale,
    top: y(layout.top),
    centreX: origin.x + layout.centreX * scale,
    maxWidth: layout.maxWidth * scale,
    ...(image === undefined
      ? {}
      : {
          image: {
            x: origin.x + image.x * scale,
            y: y(image.y),
            width: image.width * scale,
            height: image.height * scale,
          },
        }),
    ...(number === undefined
      ? {}
      : {
          number: {
            top: y(number.top),
            height: number.height * scale,
            fontPx: number.fontPx * scale,
            padX: number.padX * scale,
            padY: number.padY * scale,
            minFontPx: number.minFontPx * scale,
          },
        }),
  };
}
