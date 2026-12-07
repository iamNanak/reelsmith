import type { Rect, Size } from './geometry.js';

/**
 * The camera's view: the part of the frame that fills the canvas. Footage reaches render
 * already cover-fitted to the canvas (encode scales the display frame until it fills the
 * canvas and crops the centre), so points given as fractions of the source go through the
 * same fit to land on frame pixels.
 */
export function sourceToFrame(
  point: { readonly x: number; readonly y: number },
  source: Size,
  frame: Size,
): { x: number; y: number } {
  const scale = Math.max(frame.width / source.width, frame.height / source.height);
  const cropX = (source.width * scale - frame.width) / 2;
  const cropY = (source.height * scale - frame.height) / 2;
  return { x: point.x * source.width * scale - cropX, y: point.y * source.height * scale - cropY };
}

/**
 * The same as sourceToFrame when encode moved the crop (auto-reframe): `crop` says where this
 * frame was cut from the scaled source, so the camera aims at the same face the crop follows.
 */
export function sourceToCrop(
  point: { readonly x: number; readonly y: number },
  crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): { x: number; y: number } {
  return { x: point.x * crop.width - crop.x, y: point.y * crop.height - crop.y };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The frame rect shown at `scale`, centred on `target` (frame pixels) but kept inside the frame
 * so no border ever shows. Undefined at scale 1 or below: the frame is drawn as it is.
 */
export function cameraView(
  frame: Size,
  zoom: { readonly scale: number; readonly target: { x: number; y: number } },
): Rect | undefined {
  if (zoom.scale <= 1) return undefined;
  const width = frame.width / zoom.scale;
  const height = frame.height / zoom.scale;
  return {
    x: clamp(zoom.target.x - width / 2, 0, frame.width - width),
    y: clamp(zoom.target.y - height / 2, 0, frame.height - height),
    width,
    height,
  };
}
