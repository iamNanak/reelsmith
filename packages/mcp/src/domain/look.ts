import type { RenderReport } from '@reelsmith/schema';

export const MAX_LOOK_FRAMES = 8;
export const DEFAULT_LOOK_FRAMES = 6;
export const MAX_IMAGE_BYTES = 400 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 2.5 * 1024 * 1024;

export type LookSize = 'small' | 'medium' | 'large';

/** Longest edge in pixels for each `look` size. */
export const LOOK_SIZE_PX: Readonly<Record<LookSize, number>> = {
  small: 256,
  medium: 512,
  large: 768,
};

/**
 * Which moments to show: the requested ones (clamped into the video, first 8), or 6 evenly
 * spaced moments that avoid the very first and last frame.
 */
export function pickLookTimes(durationMs: number, requested?: readonly number[]): number[] {
  const last = Math.max(0, durationMs - 1);
  if (requested !== undefined && requested.length > 0) {
    return requested
      .slice(0, MAX_LOOK_FRAMES)
      .map((ms) => Math.min(Math.max(0, Math.round(ms)), last));
  }
  const step = durationMs / (DEFAULT_LOOK_FRAMES + 1);
  return Array.from({ length: DEFAULT_LOOK_FRAMES }, (_, i) => Math.round(step * (i + 1)));
}

/** The caption word on screen at `atMs` (output time), if the report knows it. */
export function visibleWordAt(report: RenderReport | undefined, atMs: number): string | undefined {
  const event = report?.captionEvents.find((e) => e.startMs <= atMs && atMs < e.endMs);
  return event?.text;
}

export function lookLabel(atMs: number, word: string | undefined): string {
  const time = `${(atMs / 1000).toFixed(1)}s`;
  return word === undefined ? time : `${time} "${word}"`;
}

export interface ImageBudgetDecision {
  /** Indexes of the images to send, in order. */
  readonly keep: readonly number[];
  readonly notes: readonly string[];
}

/** Drops images over 400 KB each, and stops before the total passes 2.5 MB. */
export function fitImageBudget(
  sizes: readonly number[],
  labels: readonly string[],
): ImageBudgetDecision {
  const keep: number[] = [];
  const notes: string[] = [];
  let total = 0;
  sizes.forEach((size, i) => {
    const label = labels[i] ?? String(i);
    if (size > MAX_IMAGE_BYTES) {
      notes.push(
        `frame ${label} skipped: ${kb(size)} is over the 400 KB limit; ask for size "small"`,
      );
    } else if (total + size > MAX_TOTAL_IMAGE_BYTES) {
      notes.push(`frame ${label} skipped: the reply would pass 2.5 MB; ask for fewer frames`);
    } else {
      keep.push(i);
      total += size;
    }
  });
  return { keep, notes };
}

function kb(bytes: number): string {
  return `${String(Math.round(bytes / 1024))} KB`;
}
