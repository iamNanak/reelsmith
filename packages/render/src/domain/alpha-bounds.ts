import type { Rect, Size } from './geometry.js';

/**
 * Bounding boxes of drawn pixels. The hybrid renderer moves only a layer's bounding box from
 * CanvasKit to the compositor (0006), so it needs the box of everything a layer draws.
 */

function rowHasInk(data: Uint8Array, start: number, width: number): boolean {
  for (let x = 0; x < width; x += 1) {
    if (data[start + x * 4 + 3] !== 0) return true;
  }
  return false;
}

function columnRange(data: Uint8Array, size: Size, rows: { top: number; bottom: number }) {
  let left = size.width;
  let right = -1;
  for (let y = rows.top; y <= rows.bottom; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      if (data[(y * size.width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  return { left, right };
}

/** The smallest rectangle holding every pixel with alpha > 0; undefined when all are clear. */
export function alphaBounds(data: Uint8Array, size: Size): Rect | undefined {
  const rowBytes = size.width * 4;
  let top = 0;
  while (top < size.height && !rowHasInk(data, top * rowBytes, size.width)) top += 1;
  if (top === size.height) return undefined;
  let bottom = size.height - 1;
  while (!rowHasInk(data, bottom * rowBytes, size.width)) bottom -= 1;
  const { left, right } = columnRange(data, size, { top, bottom });
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

export function unionRect(a: Rect | undefined, b: Rect | undefined): Rect | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  return { x, y, width: right - x, height: bottom - y };
}

/** Grows `rect` by `pad` on every side, then clips it to the frame. Undefined when outside. */
export function padAndClip(rect: Rect, pad: number, frame: Size): Rect | undefined {
  const x = Math.max(0, Math.floor(rect.x - pad));
  const y = Math.max(0, Math.floor(rect.y - pad));
  const right = Math.min(frame.width, Math.ceil(rect.x + rect.width + pad));
  const bottom = Math.min(frame.height, Math.ceil(rect.y + rect.height + pad));
  if (right <= x || bottom <= y) return undefined;
  return { x, y, width: right - x, height: bottom - y };
}
