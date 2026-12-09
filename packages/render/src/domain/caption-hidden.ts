import type { FrameRate, RenderReport, TimeRange } from '@reelsmith/schema';
import { captionEvents, shownAtMs } from './caption-frame.js';
import type { CaptionUnit } from './caption-units.js';
import { withoutHidden } from './cue-schedule.js';

/**
 * Output-time ranges, half-open [startMs, endMs), in which no caption draws (a hook card is on).
 * Captions are not re-timed: the first frame after a range shows whatever page and word are
 * current then, mid-page if need be. Empty: captions draw as always.
 */
export type CaptionHiddenRanges = readonly TimeRange[];

/** True when a frame starting at `atMs` falls inside a hidden range. */
export function captionHiddenAt(hidden: CaptionHiddenRanges, atMs: number): boolean {
  return hidden.some((range) => range.startMs <= atMs && atMs < range.endMs);
}

/**
 * RenderReport.captionEvents with the hidden parts taken out. Each range is snapped to the
 * frames the pass hides (a frame is hidden when its start time is inside the range), the same
 * grid the events are snapped to, so the report matches the pixels.
 */
export function shownCaptionEvents(
  units: readonly CaptionUnit[],
  rate: FrameRate,
  hidden: CaptionHiddenRanges,
): RenderReport['captionEvents'] {
  const events = captionEvents(units, rate);
  if (hidden.length === 0) return events;
  const snapped = hidden.map((range) => ({
    startMs: shownAtMs(rate, range.startMs),
    endMs: shownAtMs(rate, range.endMs),
  }));
  return withoutHidden(events, snapped);
}
