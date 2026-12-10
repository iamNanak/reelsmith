import type { Rect, Size } from './geometry.js';
import type { ImageCover } from '../ports/visual-frames.port.js';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

/**
 * The part of a picture to draw so it fills `box` without stretching (CSS `object-fit: cover`):
 * the largest crop with the box's shape, made `zoom` times tighter, placed by `x`/`y` inside
 * the room left over. Without `cover` the whole picture is drawn (stretched), as before.
 */
export function coverSource(image: Size, box: Size, cover: ImageCover | undefined): Rect {
  if (cover === undefined || box.width <= 0 || box.height <= 0) {
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const boxAspect = box.width / box.height;
  const wide = image.width / image.height > boxAspect;
  const baseWidth = wide ? image.height * boxAspect : image.width;
  const baseHeight = wide ? image.height : image.width / boxAspect;
  const zoom = Math.max(1, Number.isFinite(cover.zoom) ? cover.zoom : 1);
  const width = baseWidth / zoom;
  const height = baseHeight / zoom;
  return {
    x: (image.width - width) * clamp(cover.x, 0, 1),
    y: (image.height - height) * clamp(cover.y, 0, 1),
    width,
    height,
  };
}
