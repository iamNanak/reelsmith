import { frameRateToFps, type FrameRate } from '@reelsmith/schema';

/** Pixel size of a mask frame. */
export interface MaskSize {
  readonly width: number;
  readonly height: number;
}

const MAX_SIDE = 960;

/**
 * Mask size for a clip's display size (rotation already applied): scaled down so the longest
 * side is at most 960 px, aspect kept, both sides even, never cropped (0003 "Person mask file").
 */
export function maskGeometry(display: MaskSize): MaskSize {
  const scale = Math.min(1, MAX_SIDE / Math.max(display.width, display.height));
  return { width: toEven(display.width * scale), height: toEven(display.height * scale) };
}

/** Nearest even number, at least 2 and never above MAX_SIDE. */
function toEven(value: number): number {
  return Math.min(MAX_SIDE, Math.max(2, 2 * Math.round(value / 2)));
}

/** Frames the mask should hold: one per frame on the clip's grid. */
export function expectedMaskFrames(media: {
  readonly durationMs: number;
  readonly frameRate: FrameRate;
}): number {
  return Math.round((media.durationMs / 1000) * frameRateToFps(media.frameRate));
}

/** Measured in D1 (0005): FFV1 gray masks run about 1 MB per second at 540x960. */
const BYTES_PER_SECOND_AT_540X960 = 1_000_000;
const REFERENCE_AREA = 540 * 960;
/** Busy, soft-edged clips measured up to 1.2 MB/s; ask for twice the estimate. */
const SAFETY_FACTOR = 2;
const HEADROOM_BYTES = 64 * 1024 * 1024;

export function estimateMaskBytes(size: MaskSize, durationMs: number): number {
  const area = (size.width * size.height) / REFERENCE_AREA;
  return Math.round(BYTES_PER_SECOND_AT_540X960 * area * (durationMs / 1000));
}

export interface RoomInput {
  readonly geometry: MaskSize;
  readonly durationMs: number;
  readonly freeBytes: number;
}

/** True when the disk has room for the mask with a safety margin. */
export function hasRoomForMask({ geometry, durationMs, freeBytes }: RoomInput): boolean {
  const needed = estimateMaskBytes(geometry, durationMs) * SAFETY_FACTOR + HEADROOM_BYTES;
  return freeBytes >= needed;
}
