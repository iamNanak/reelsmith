/**
 * How a shot sits in a reel frame: wide footage stays wide (a 4:3 window on white), tall footage
 * fills the frame; either way, how much the kept picture is blown up. Pure.
 */
import type { ShotCrop } from './footage-frame.js';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Framing {
  /** A wide shot shown as a 4:3 window across a white frame. */
  readonly onWhite: boolean;
  /** Source pixels → reel pixels; above about 1.3 the picture turns soft. */
  readonly scale: number;
}

/** The reel's full frame (9:16). */
export const REEL_FRAME: Size = { width: 1080, height: 1920 };
export const DEFAULT_MAX_UPSCALE = 1.3;

const isWide = (source: Size): boolean => source.width > source.height * 1.05;

/** The framing of a shot's kept band in a box (the full frame, or a split's top half). */
export function framingFor(source: Size, crop: ShotCrop, box: Size = REEL_FRAME): Framing {
  const onWhite = isWide(source) && box.height > box.width;
  const target = onWhite ? { width: box.width, height: (box.width * 3) / 4 } : box;
  const keptHeight = source.height * (1 - crop.top - crop.bottom);
  if (source.width <= 0 || keptHeight <= 0) return { onWhite, scale: Number.POSITIVE_INFINITY };
  const scale = Math.max(target.width / source.width, target.height / keptHeight);
  return { onWhite, scale: Math.round(scale * 100) / 100 };
}

/** The max upscale from REELSMITH_FOOTAGE_MAX_UPSCALE (1–4), else 1.3. */
export function maxUpscaleFrom(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 4 ? parsed : DEFAULT_MAX_UPSCALE;
}
