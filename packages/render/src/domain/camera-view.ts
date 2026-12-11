import type { FrameRate } from '@reelsmith/schema';
import { frameIndexAtMs } from './frame-clock.js';
import type { FrameView, Rect, Size } from './geometry.js';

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

type Point = { readonly x: number; readonly y: number };

/**
 * Where a source point (fractions of the source) seen at a source moment lands on the frame,
 * in frame pixels; undefined when no output frame shows that moment (it was cut).
 */
export type SourceToFrameAt = (
  point: Point,
  sourceMs: number,
) => { x: number; y: number } | undefined;

export interface FramingInput {
  readonly source: Size;
  readonly frame: Size;
  /**
   * Encode's auto-reframe crops, output frame by output frame (`FrameSource.crops`), with the
   * frame rate and the cut map that find a source moment's frame. Absent: the centre cover-fit.
   */
  readonly crops?: {
    readonly list: readonly Rect[];
    readonly rate: FrameRate;
    readonly toOutputMs: (sourceMs: number) => number | undefined;
  };
}

/**
 * Maps face-track points onto the frame the way the footage was cut: through the crop of the
 * output frame that shows them when encode moved the crop (sourceToCrop, as the camera and the
 * split band do), else through the centre cover-fit (sourceToFrame), at any moment.
 */
export function sourceToFrameAt(input: FramingInput): SourceToFrameAt {
  const { crops, source, frame } = input;
  if (crops === undefined || crops.list.length === 0) {
    return (point) => sourceToFrame(point, source, frame);
  }
  const last = crops.list.length - 1;
  return (point, sourceMs) => {
    const outputMs = crops.toOutputMs(sourceMs);
    if (outputMs === undefined) return undefined;
    const index = Math.min(last, Math.max(0, frameIndexAtMs(crops.rate, outputMs)));
    const crop = crops.list[index];
    return crop === undefined ? undefined : sourceToCrop(point, crop);
  };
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

interface Zoom {
  readonly scale: number;
  readonly target: { x: number; y: number };
}

/**
 * The camera on a blur-filled clip: it pushes in inside the sharp `picture` (canvas pixels),
 * which keeps its place, instead of scaling the whole canvas so the picture box grows. The
 * returned view is the full-surface rect that draws the zoomed picture over itself; `clip`
 * keeps the backdrop around it still.
 */
export function pictureView(frame: Size, picture: Rect, zoom: Zoom): FrameView | undefined {
  const covers = picture.x <= 0 && picture.y <= 0;
  if (covers && picture.width >= frame.width && picture.height >= frame.height) {
    return cameraView(frame, zoom);
  }
  const target = { x: zoom.target.x - picture.x, y: zoom.target.y - picture.y };
  const inner = cameraView(picture, { scale: zoom.scale, target });
  if (inner === undefined) return undefined;
  return {
    x: picture.x + inner.x - picture.x / zoom.scale,
    y: picture.y + inner.y - picture.y / zoom.scale,
    width: frame.width / zoom.scale,
    height: frame.height / zoom.scale,
    clip: picture,
  };
}
