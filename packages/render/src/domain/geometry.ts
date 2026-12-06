/** Pixel rectangles and the 9:16 platform safe zone (Instagram, TikTok, YouTube Shorts). */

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

export const CANVAS_9X16: Size = { width: 1080, height: 1920 };

/**
 * Where text may go on a 1080×1920 frame: not in the right 12% (x > 950, where the like and
 * share buttons sit), mirrored on the left (x < 130), and not in the bottom 20% (y > 1536).
 */
export const SAFE_BOX_9X16: Rect = { x: 130, y: 0, width: 820, height: 1536 };

/** Text shorter than 4% of the frame height is hard to read on a phone. */
const MIN_TEXT_SHARE = 0.04;

export function minTextPx(frameHeight: number): number {
  return Math.ceil(frameHeight * MIN_TEXT_SHARE);
}

export const MIN_TEXT_PX = minTextPx(CANVAS_9X16.height);

export function isInsideBox(rect: Rect, box: Rect): boolean {
  return (
    rect.x >= box.x &&
    rect.y >= box.y &&
    rect.x + rect.width <= box.x + box.width &&
    rect.y + rect.height <= box.y + box.height
  );
}
