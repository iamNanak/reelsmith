import { splitActiveRange, splitRow, type PlanIssue } from '@reelsmith/schema';
import type { VisualFrameFn } from '../ports/visual-frames.port.js';
import type { SplitCandidate } from './split-setup.js';
import { visualRequest, type VisualPlace } from './visual-request.js';
import type { ScheduledVisual } from './visual-setup.js';

/**
 * A data visual never covers the speaker's face. When viz finds no face-clear room that keeps
 * a lower-plate or behind-speaker visual readable (`noRoom`), it is shown as a split instead:
 * the visual in the top half, the speaker in the bottom half. Where the canvas cannot split
 * (or the captions sit in the top half) viz draws the split full-screen. A top-card that
 * touches the face is tried as a lower-plate first.
 */
export interface VisualFallback {
  readonly id: string;
  readonly from: string;
  readonly to: 'lower-plate' | 'split' | 'full-screen';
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

type FallbackLayout = VisualFallback['to'];

/** The visual in another layout; a split drops the face data, a plate keeps it to be probed. */
function asLayout(item: ScheduledVisual, layout: FallbackLayout): ScheduledVisual {
  const { visual, theme, window, words, exitByMs, family, beatsMs } = item;
  const kept =
    layout === 'lower-plate'
      ? {
          ...(item.speakerBoxes === undefined ? {} : { speakerBoxes: item.speakerBoxes }),
          ...(item.faceBox === undefined ? {} : { faceBox: item.faceBox }),
          ...(item.splitAim === undefined ? {} : { splitAim: item.splitAim }),
        }
      : {};
  return {
    visual: { ...visual, layout },
    theme,
    window,
    words,
    ...(exitByMs === undefined ? {} : { exitByMs }),
    ...(family === undefined ? {} : { family }),
    ...(beatsMs === undefined ? {} : { beatsMs }),
    ...kept,
  };
}

const CENTRE = { x: 0.5, y: 0.5 };

/** A top-card over the face is tried as a lower-plate first; that can still end as a split. */
interface Probe {
  readonly frames: VisualFrameFn;
  readonly place: VisualPlace;
}

/** Where a visual ends up when nothing clear of the face is left, and the splits it adds. */
interface End {
  readonly to: 'split' | 'full-screen';
  readonly splits: SplitCandidate[];
}

function settleOne(
  item: ScheduledVisual,
  probe: Probe,
  end: End,
): { readonly item: ScheduledVisual; readonly fallback?: VisualFallback } {
  if (!hasNoRoom(item, probe.frames, probe.place)) return { item };
  const from = item.visual.layout;
  if (from === 'top-card') {
    const plate = asLayout(item, 'lower-plate');
    if (!hasNoRoom(plate, probe.frames, probe.place)) {
      return { item: plate, fallback: { id: item.visual.id, from, to: 'lower-plate' } };
    }
  }
  const range = splitActiveRange(item.window, item.exitByMs);
  if (end.to === 'split' && range.endMs > range.startMs)
    end.splits.push({ range, aim: item.splitAim ?? CENTRE });
  return { item: asLayout(item, end.to), fallback: { id: item.visual.id, from, to: end.to } };
}

export function settleFallbacks(
  scheduled: readonly ScheduledVisual[],
  frames: VisualFrameFn,
  place: VisualPlace,
): SettledVisuals {
  const to = splitRow(place.size, place.captionBox?.y) !== undefined ? 'split' : 'full-screen';
  const fallbacks: VisualFallback[] = [];
  const splits: SplitCandidate[] = [];
  const settled = scheduled.map((item) => {
    const one = settleOne(item, { frames, place }, { to, splits });
    if (one.fallback !== undefined) fallbacks.push(one.fallback);
    return one.item;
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
