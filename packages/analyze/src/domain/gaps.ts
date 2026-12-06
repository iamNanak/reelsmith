import type { TimeRange, TranscriptWord } from '@reelsmith/schema';

/** Silences shorter than this are natural pauses, not dead air. */
export const DEAD_AIR_MIN_MS = 400;
/** Voiced scraps shorter than this are breaths or word tails, not a dropped filler. */
export const VOICED_GAP_MIN_MS = 250;

export interface DeadAirInput {
  readonly words: readonly TranscriptWord[];
  readonly speech: readonly TimeRange[];
  readonly durationMs: number;
  readonly minMs?: number;
}

/** Stretches of at least `minMs` (400 ms) with no transcript word and no voice activity. */
export function findDeadAir({
  words,
  speech,
  durationMs,
  minMs = DEAD_AIR_MIN_MS,
}: DeadAirInput): TimeRange[] {
  const sound = union([...words.map((word) => word.range), ...speech]);
  const gaps: TimeRange[] = [];
  let cursor = 0;
  for (const range of sound) {
    gaps.push({ startMs: cursor, endMs: Math.min(range.startMs, durationMs) });
    cursor = Math.max(cursor, range.endMs);
  }
  gaps.push({ startMs: cursor, endMs: durationMs });
  return gaps.filter((gap) => gap.endMs - gap.startMs >= minMs);
}

export interface VoicedGapInput {
  readonly words: readonly TranscriptWord[];
  readonly speech: readonly TimeRange[];
}

/**
 * Voice activity between two transcript words. Whisper drops "um" and "uh", so these are
 * where the unheard fillers are; they are proposals for the agent, never cut on their own.
 */
export function findVoicedGaps({ words, speech }: VoicedGapInput): TimeRange[] {
  const between = words.slice(1).map((word, k) => ({
    startMs: words[k]?.range.endMs ?? word.range.startMs,
    endMs: word.range.startMs,
  }));
  return between
    .flatMap((gap) => speech.map((range) => intersect(gap, range)))
    .filter((range): range is TimeRange => range !== undefined)
    .filter((range) => range.endMs - range.startMs >= VOICED_GAP_MIN_MS);
}

function intersect(a: TimeRange, b: TimeRange): TimeRange | undefined {
  const startMs = Math.max(a.startMs, b.startMs);
  const endMs = Math.min(a.endMs, b.endMs);
  return endMs > startMs ? { startMs, endMs } : undefined;
}

/** Sorted, merged ranges. */
export function union(ranges: readonly TimeRange[]): TimeRange[] {
  const sorted = [...ranges].sort((a, b) => a.startMs - b.startMs);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && range.startMs <= last.endMs) {
      merged[merged.length - 1] = {
        startMs: last.startMs,
        endMs: Math.max(last.endMs, range.endMs),
      };
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}
