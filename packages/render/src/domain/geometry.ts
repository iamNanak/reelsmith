/**
 * Pixel rectangles and the platform safe zone (Instagram, TikTok, YouTube Shorts). Frame sizes
 * come only from `canvasSize()` in @reelsmith/schema; nothing here assumes a canvas.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The like and share buttons cover the right 12%; the left is kept the same for balance. */
const SIDE_SHARE = 0.12;
/** The caption, username and music line cover the bottom 20%. */
const BOTTOM_SHARE = 0.2;
/** Text shorter than 4% of the frame height is hard to read on a phone. */
const MIN_TEXT_SHARE = 0.04;

/**
 * Where text may go on a frame: not in the right 12% (mirrored on the left) and not in the
 * bottom 20%. The 9:16 rules scale with the frame, so 1080×1920 gives x 130–950, y 0–1536.
 */
export function safeBox(frame: Size): Rect {
  const side = Math.round(frame.width * SIDE_SHARE);
  return {
    x: side,
    y: 0,
    width: frame.width - 2 * side,
    height: Math.round(frame.height * (1 - BOTTOM_SHARE)),
  };
}

/** 4% of the frame height, rounded up: 77 px at 1920, 44 px at 1080. */
export function minTextPx(frameHeight: number): number {
  return Math.ceil(frameHeight * MIN_TEXT_SHARE);
}

export function isInsideBox(rect: Rect, box: Rect): boolean {
  return (
    rect.x >= box.x &&
    rect.y >= box.y &&
    rect.x + rect.width <= box.x + box.width &&
    rect.y + rect.height <= box.y + box.height
  );
}
