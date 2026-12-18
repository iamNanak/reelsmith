import type { CanvasSize } from '@reelsmith/schema';

/** The circle's square (the same shape as a safe-area Box; kept apart so safe-area can import this file). */
interface SquareBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where a face-circle layout puts the speaker's circle, and where the board above it ends. */
export interface FaceCircleGeometry {
  /** The circle's bounding square, whole pixels. */
  readonly circle: SquareBox;
  /** Board content ends here (y, px). */
  readonly boardBottom: number;
}

/** Frames wider than this (width / height) have no room for a board above a circle. */
const MAX_ASPECT = 0.85;
/** The circle's diameter as a share of the frame width. */
const DIAMETER_SHARE = 0.38;
/** The circle's bottom edge, as a share of the frame height. */
const BOTTOM_SHARE = 0.92;
/** The gap between the board and the circle, as a share of the frame height. */
const GAP_SHARE = 0.13;

/**
 * Room kept between the board and the captions: the same value as captionGapPx in
 * safe-area.ts (half the 4% minimum text size plus the 3% entry rise), computed here because
 * safe-area imports this file.
 */
function captionGap(size: CanvasSize): number {
  return Math.round(Math.ceil(size.height * 0.04) * 0.5) + Math.round(size.height * 0.03);
}

/**
 * The circle and board edge of a face-circle layout. Undefined where the layout cannot be
 * drawn: a canvas wider than 0.85, or captions whose top is less than a caption gap below
 * the board's bottom.
 */
export function faceCircleGeometry(
  size: CanvasSize,
  captionTopY?: number,
): FaceCircleGeometry | undefined {
  if (size.width / size.height > MAX_ASPECT) return undefined;
  const d = Math.round(DIAMETER_SHARE * size.width);
  const y = Math.round(BOTTOM_SHARE * size.height) - d;
  const boardBottom = y - Math.round(GAP_SHARE * size.height);
  if (captionTopY !== undefined && captionTopY < boardBottom + captionGap(size)) return undefined;
  const x = Math.round((size.width - d) / 2);
  return { circle: { x, y, width: d, height: d }, boardBottom };
}
