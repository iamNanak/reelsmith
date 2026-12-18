import type { Rect, Size } from './geometry.js';

/** Where to draw a whole picture so it fits inside `box`, aspect kept and centred (`contain`). */
export function containRect(image: Size, box: Rect): Rect {
  if (image.width <= 0 || image.height <= 0) return box;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}
