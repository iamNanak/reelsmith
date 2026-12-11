import { linePitchPx } from './caption-line-pitch.js';
import type { Backdrop } from './caption-backdrop.js';
import type { CaptionLayout } from './caption-layout.js';
import { captionTextArea, type CaptionLook } from './caption-paint.js';
import { translationReservePx } from './caption-translation-paint.js';
import type { Rect, Size } from './geometry.js';

/**
 * An adaptive scrim: a soft dark (or, under dark ink, light) backing drawn behind a caption page
 * only where the footage behind it is busy or bright enough to hurt reading. Pure; the caption
 * pass measures the footage once per page and draws the scrim under the page.
 */

/** Below this much needed help the text reads fine and no scrim is drawn. */
const MIN_NEED = 0.15;
const MIN_ALPHA = 0.2;
const MAX_ALPHA = 0.6;
/** Scrim opacity moves in these steps, so near-equal pages share one look. */
const ALPHA_STEP = 0.05;
/** An outline, strong shadow or glow already helps; the scrim only covers the rest. */
const SELF_HELP = 0.6;

/** Where the page's text sits on the canvas: its widest line across, all its lines down. */
export function scrimTextRect(layout: CaptionLayout, look: CaptionLook): Rect {
  const rowPx = linePitchPx(layout, look.lineHeight);
  const belowPx = translationReservePx(look.translation, layout.translation);
  const top = look.bottomY - belowPx - layout.lines.length * rowPx;
  const pieces = layout.lines.flatMap((line) => line.pieces);
  const left = Math.min(...pieces.map((piece) => piece.x));
  const right = Math.max(...pieces.map((piece) => piece.x + piece.width));
  const area = captionTextArea(look);
  const height = layout.lines.length * rowPx + belowPx;
  if (pieces.length === 0 || layout.translation !== undefined) {
    return { x: look.safeBox.x, y: top, width: look.safeBox.width, height };
  }
  return { x: area.x + left, y: top, width: right - left, height };
}

/** Whether the look already puts a plate behind the whole line or page. */
function backed(look: CaptionLook): boolean {
  const { treatment } = look;
  return treatment.kind === 'box' && treatment.shape !== 'word';
}

function selfHelps(look: CaptionLook): boolean {
  const kind = look.treatment.kind;
  return look.stroke !== undefined || kind === 'outline' || kind === 'strong' || kind === 'glow';
}

/** The scrim's opacity for this backdrop and look, 0 for none. */
export function scrimAlpha(backdrop: Backdrop, look: CaptionLook): number {
  if (backed(look)) return 0;
  const need = backdrop.boost * (selfHelps(look) ? SELF_HELP : 1);
  if (need < MIN_NEED) return 0;
  const alpha = Math.min(MAX_ALPHA, MIN_ALPHA + 0.45 * need);
  return Math.round(alpha / ALPHA_STEP) * ALPHA_STEP;
}

export interface ScrimShape {
  /** The text's rect (`scrimTextRect`). */
  readonly text: Rect;
  readonly fontPx: number;
  readonly frame: Size;
  readonly alpha: number;
  /** The ink is light: the scrim is black; under dark ink it is white. */
  readonly lightInk: boolean;
  /** A solid colour instead (a caption pill), with this soft edge in pixels. */
  readonly solid?: { readonly rgb: readonly [number, number, number]; readonly edgePx: number };
}

/** Distance from a point to a rounded rect's edge: negative inside. */
function roundedDistance(x: number, y: number, core: Rect & { radius: number }): number {
  const qx = Math.abs(x - (core.x + core.width / 2)) - (core.width / 2 - core.radius);
  const qy = Math.abs(y - (core.y + core.height / 2)) - (core.height / 2 - core.radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - core.radius;
}

function clampBox(rect: Rect, frame: Size): Rect {
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const right = Math.min(frame.width, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(frame.height, Math.ceil(rect.y + rect.height));
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/** The scrim as an unpremultiplied RGBA region: a padded rounded rect that fades out softly. */
export function scrimRegion(shape: ScrimShape): { box: Rect; data: Uint8Array } | undefined {
  const { text, fontPx } = shape;
  const padX = Math.round(0.55 * fontPx);
  const padY = Math.round(0.3 * fontPx);
  const feather = shape.solid?.edgePx ?? Math.max(1, Math.round(0.4 * fontPx));
  const core = {
    x: text.x - padX,
    y: text.y - padY,
    width: text.width + 2 * padX,
    height: text.height + 2 * padY,
    radius: Math.round(0.5 * fontPx),
  };
  const outer = { x: core.x - feather, y: core.y - feather };
  const size = { width: core.width + 2 * feather, height: core.height + 2 * feather };
  const box = clampBox({ ...outer, ...size }, shape.frame);
  if (box.width === 0 || box.height === 0) return undefined;
  const data = new Uint8Array(box.width * box.height * 4);
  const grey = shape.lightInk ? 0 : 255;
  const [r, g, b] = shape.solid?.rgb ?? [grey, grey, grey];
  for (let row = 0; row < box.height; row += 1) {
    for (let col = 0; col < box.width; col += 1) {
      const distance = roundedDistance(box.x + col + 0.5, box.y + row + 0.5, core);
      const t = Math.min(1, Math.max(0, distance / feather));
      const at = (row * box.width + col) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = Math.round(255 * shape.alpha * (1 - t * t * (3 - 2 * t)));
    }
  }
  return { box, data };
}
