/**
 * The cover crop band. The hook card is also the reel's cover (the first frame), and feed grids
 * show a 1:1 crop of the 9:16 reel: only y 420–1500 of the 1080×1920 design canvas. A card
 * outside that band is cut off in the grid. Shares of the design height, so the band scales with
 * the design canvas. Pure.
 */
export const COVER_BAND_SHARE = { top: 420 / 1920, bottom: 1500 / 1920 } as const;

export interface CoverBand {
  readonly top: number;
  readonly bottom: number;
}

/** The band in design pixels, rounded: y 420–1500 on a 1920-high design. */
export function coverBand(designHeight: number): CoverBand {
  return {
    top: Math.round(designHeight * COVER_BAND_SHARE.top),
    bottom: Math.round(designHeight * COVER_BAND_SHARE.bottom),
  };
}
