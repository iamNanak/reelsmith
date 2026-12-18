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
 * keeps its text above 0.6 × 150 = 90 px, over the 77 px floor.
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
}

/** The number's plate: its top and height; its width comes from the measured text per frame. */
export interface HeaderNumberBox {
  readonly top: number;
  readonly height: number;
  readonly fontPx: number;
  readonly padX: number;
  readonly padY: number;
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
    number = { top: bottom - height, height, fontPx: HEADER_NUMBER_PX * scale, padX, padY };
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

/** The fit at a scale, or nothing when no part is left. */
function fitted(input: HeaderInput, issues: readonly PlanIssue[]): HeaderFit {
  const layout = layoutHookHeader({ ...input, scale: scaleFor(input) });
  return layout === undefined ? { issues } : { layout, issues };
}

/**
 * Fits the header between the safe-box top and the text: shrink to fit, never below 0.6;
 * below that drop the picture, then (if the number alone still does not fit) the number.
 */
export function fitHookHeader(input: HeaderInput): HeaderFit {
  if (!input.image && !input.count) return { issues: [] };
  if (scaleFor(input) >= HEADER_MIN_SCALE) return fitted(input, []);
  const issues: PlanIssue[] = [];
  if (input.image) {
    issues.push(dropped('image'));
    const countOnly = { ...input, image: false };
    if (!countOnly.count) return { issues };
    if (scaleFor(countOnly) >= HEADER_MIN_SCALE) return fitted(countOnly, issues);
  }
  issues.push(dropped('count'));
  return { issues };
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
          },
        }),
  };
}
