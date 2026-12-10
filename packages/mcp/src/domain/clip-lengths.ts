/** Clip length choices, as OpusClip names them; `auto` favours 20–60 s shorts. */
export const CLIP_LENGTHS = ['auto', '0-30s', '30-60s', '60-90s', '90s-3m', '3-5m'] as const;

export type ClipLength = (typeof CLIP_LENGTHS)[number];

export interface LengthBand {
  readonly minMs: number;
  readonly maxMs: number;
  /** Lengths near this rank a little higher. */
  readonly idealMs: number;
}

const BANDS: Readonly<Record<ClipLength, LengthBand>> = {
  auto: { minMs: 12_000, maxMs: 90_000, idealMs: 40_000 },
  '0-30s': { minMs: 8_000, maxMs: 30_000, idealMs: 22_000 },
  '30-60s': { minMs: 30_000, maxMs: 60_000, idealMs: 45_000 },
  '60-90s': { minMs: 60_000, maxMs: 90_000, idealMs: 75_000 },
  '90s-3m': { minMs: 90_000, maxMs: 180_000, idealMs: 120_000 },
  '3-5m': { minMs: 180_000, maxMs: 300_000, idealMs: 240_000 },
};

export function lengthBand(length: ClipLength): LengthBand {
  return BANDS[length];
}

/** 1 at the ideal length, falling to 0 at either edge of the band. */
export function lengthFit(band: LengthBand, durationMs: number): number {
  if (durationMs < band.minMs || durationMs > band.maxMs) return 0;
  const edge = durationMs < band.idealMs ? band.minMs : band.maxMs;
  const reach = Math.abs(band.idealMs - edge);
  return reach === 0 ? 1 : 1 - Math.abs(durationMs - band.idealMs) / reach;
}
