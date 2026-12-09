import type { FrameRate, RenderReport } from '@reelsmith/schema';
import type { CaptionPage } from './caption-pages.js';
import type { CaptionUnit } from './caption-units.js';
import { firstFrameAtOrAfter, frameStartMs } from './frame-clock.js';

/**
 * What the caption pass draws at one moment. Frames are sampled at their start time, so a word
 * lights up on the first frame that starts at or after the word: never early, under one frame
 * late (≤ 33.4 ms at 29.97 fps, ≤ 16.7 ms at 60 fps).
 */
export interface CaptionState {
  readonly pageIndex: number;
  readonly page: CaptionPage;
  /** Undefined between words on a visible page. */
  readonly unit: CaptionUnit | undefined;
}

function contains(range: { startMs: number }, endMs: number, atMs: number): boolean {
  return range.startMs <= atMs && atMs < endMs;
}

export function captionAt(pages: readonly CaptionPage[], atMs: number): CaptionState | undefined {
  const pageIndex = pages.findIndex((page) => contains(page, page.endMs, atMs));
  const page = pages[pageIndex];
  if (page === undefined) return undefined;
  const unit = page.lines.flat().find((candidate) => {
    return contains(candidate, candidate.highlightEndMs, atMs);
  });
  return { pageIndex, page, unit };
}

type CaptionEvent = RenderReport['captionEvents'][number];

/** The start of the first frame that shows `ms`, in whole ms. */
export function shownAtMs(rate: FrameRate, ms: number): number {
  return Math.round(frameStartMs(rate, firstFrameAtOrAfter(rate, ms)));
}

/**
 * One event per unit (its first word index), in output ms snapped to the frames that show it,
 * for RenderReport.captionEvents. Golden tests compare these with the spoken words.
 */
export function captionEvents(units: readonly CaptionUnit[], rate: FrameRate): CaptionEvent[] {
  return units.map((unit) => ({
    word: unit.words[0] ?? 0,
    text: unit.text,
    startMs: shownAtMs(rate, unit.startMs),
    endMs: shownAtMs(rate, unit.highlightEndMs),
  }));
}
