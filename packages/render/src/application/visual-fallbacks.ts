import { splitActiveRange, splitRow, type PlanIssue } from '@reelsmith/schema';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { SplitCandidate } from './split-setup.js';
import { visualRequest, type VisualPlace } from './visual-request.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * A data visual never covers the speaker's face. When viz finds no face-clear room that keeps
 * a lower-plate or behind-speaker visual readable (`noRoom`), it is shown as a split instead:
 * the visual in the top half, the speaker in the bottom half. Where the canvas cannot split
 * (or the captions sit in the top half) viz draws the split full-screen.
 */
export interface VisualFallback {
  readonly id: string;
  readonly from: string;
  readonly to: 'split' | 'full-screen';
}

export interface SettledVisuals {
  readonly scheduled: readonly ScheduledVisual[];
  /** Split windows the fallbacks add, before the split row is set. */
  readonly splits: readonly SplitCandidate[];
  readonly fallbacks: readonly VisualFallback[];
}

/** The settled answer is the same on every frame, so one probe at the window start tells. */
function hasNoRoom(item: ScheduledVisual, frames: VisualFrameFn, place: VisualPlace): boolean {
  if (item.faceBox === undefined) return false;
  return frames(visualRequest(item, item.window.startMs, place)).noRoom === true;
}

function asSplit(item: ScheduledVisual): ScheduledVisual {
  const { visual, theme, window, words, exitByMs, family, beatsMs } = item;
  const split = { ...visual, layout: 'split' as const };
  return {
    visual: split,
    theme,
    window,
    words,
    ...(exitByMs === undefined ? {} : { exitByMs }),
    ...(family === undefined ? {} : { family }),
    ...(beatsMs === undefined ? {} : { beatsMs }),
  };
}

const CENTRE = { x: 0.5, y: 0.5 };

export function settleFallbacks(
  scheduled: readonly ScheduledVisual[],
  frames: VisualFrameFn,
  place: VisualPlace,
): SettledVisuals {
  const canSplit = splitRow(place.size, place.captionBox?.y) !== undefined;
  const to = canSplit ? 'split' : 'full-screen';
  const fallbacks: VisualFallback[] = [];
  const splits: SplitCandidate[] = [];
  const settled = scheduled.map((item) => {
    if (!hasNoRoom(item, frames, place)) return item;
    fallbacks.push({ id: item.visual.id, from: item.visual.layout, to });
    const range = splitActiveRange(item.window, item.exitByMs);
    if (canSplit && range.endMs > range.startMs)
      splits.push({ range, aim: item.splitAim ?? CENTRE });
    return asSplit(item);
  });
  return { scheduled: settled, splits, fallbacks };
}

/** The warning for visuals moved off the face to a split or full-screen. */
export function fallbackIssue(fallbacks: readonly VisualFallback[]): PlanIssue | undefined {
  if (fallbacks.length === 0) return undefined;
  const each = fallbacks.map((f) => `"${f.id}" (${f.from} → ${f.to})`).join(', ');
  return {
    severity: 'warning',
    code: 'VISUAL_LAYOUT_FALLBACK',
    path: 'visuals',
    message: `No room clear of the speaker's face kept visuals ${each} readable, so they use the layout after the arrow instead of covering the face.`,
    hint: 'Ask for layout "split" directly, or shorten the visual\'s label so it fits above the head.',
  };
}
