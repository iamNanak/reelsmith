import type { SpokenWord } from '../../domain/motion.js';

/** The end word holds this long before the fade-out. */
export const END_HOLD_MS = 500;
const MAX_TICK_MS = 1000;
/** No number flashes faster than this, even when the visual is short. */
const MIN_TICK_MS = 120;

export interface CountdownTiming {
  /** Local ms when the count begins: the first spoken word, or 0. */
  readonly startMs: number;
  /** How long each number shows. */
  readonly tickMs: number;
  /** True when the count had to be sped up to fit. */
  readonly compressed: boolean;
}

/** Where the count starts and how fast it runs, so it ends before the visual fades out. */
export function countdownTiming(
  motion: {
    readonly durationMs: number;
    readonly exitStartMs: number;
    readonly spoken?: readonly SpokenWord[];
  },
  from: number,
): CountdownTiming {
  const startMs = motion.spoken?.[0]?.startMs ?? 0;
  const room = motion.exitStartMs - startMs - END_HOLD_MS;
  const tickMs = Math.min(MAX_TICK_MS, Math.max(MIN_TICK_MS, room / from));
  return { startMs, tickMs, compressed: tickMs < MAX_TICK_MS };
}
