export interface LargestFitOptions<T> {
  /** Size to try first, in px. */
  readonly fromPx: number;
  /** Smallest size allowed (the 4% minimum); used even when it does not fit. */
  readonly minPx: number;
  readonly build: (px: number) => T;
  readonly fits: (built: T) => boolean;
}

/** The layout built at the largest size, stepping down 2 px at a time, that fits; else at minPx. */
export function largestFit<T>(o: LargestFitOptions<T>): T {
  for (let px = Math.round(o.fromPx); px > o.minPx; px -= 2) {
    const built = o.build(px);
    if (o.fits(built)) return built;
  }
  return o.build(o.minPx);
}
