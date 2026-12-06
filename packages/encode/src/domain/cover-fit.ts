import { filter, type Filter } from './filter-graph.js';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Every reel is 9:16 at 1080×1920. */
export const REEL_SIZE: Size = { width: 1080, height: 1920 };

export interface CoverFit {
  readonly scaleWidth: number;
  readonly scaleHeight: number;
  readonly cropX: number;
  readonly cropY: number;
}

function evenAtLeast(value: number, minimum: number): number {
  const rounded = Math.max(minimum, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

/**
 * "Cover" fit, like CSS object-fit: cover. Scale (up or down) until the frame fills the
 * target in both directions, then crop the centre. Sizes stay even for 4:2:0 video.
 * `source` is the DISPLAY size (after rotation and sample aspect ratio).
 */
export function coverFit(source: Size, target: Size): CoverFit {
  const scale = Math.max(target.width / source.width, target.height / source.height);
  const scaleWidth = evenAtLeast(source.width * scale, target.width);
  const scaleHeight = evenAtLeast(source.height * scale, target.height);
  return {
    scaleWidth,
    scaleHeight,
    cropX: Math.floor((scaleWidth - target.width) / 2),
    cropY: Math.floor((scaleHeight - target.height) / 2),
  };
}

export function coverFitFilters(source: Size, target: Size): Filter[] {
  const fit = coverFit(source, target);
  return [
    filter('scale', { w: fit.scaleWidth, h: fit.scaleHeight, flags: 'lanczos' }),
    filter('crop', { w: target.width, h: target.height, x: fit.cropX, y: fit.cropY }),
    filter('setsar', ['1']),
  ];
}
