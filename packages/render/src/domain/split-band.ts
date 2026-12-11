import type { TimeRange } from '@reelsmith/schema';
import { sourceToCrop, sourceToFrame } from './camera-view.js';
import type { FacePoint } from './face-path.js';
import type { Size } from './geometry.js';

/**
 * Where the speaker half of a split screen comes from. The bottom half shows a full-width
 * band of the footage, unscaled, aimed so the face sits 25% down it. The aim is fixed for the
 * whole split (the median face position), so the band never drifts.
 */
export interface SplitWindow {
  /** Output ms the split is on screen (schema splitActiveRange). */
  readonly range: TimeRange;
  /** The split row: the visual above, the speaker from here down. */
  readonly row: number;
  /** The aim, as fractions of the source frame. */
  readonly aim: { readonly x: number; readonly y: number };
  /**
   * Which part shows the speaker. Absent is 'bottom'; 'top' is used when B-roll takes the
   * bottom; 'middle' is the sandwich band from `row` to `endRow`.
   */
  readonly speakerHalf?: 'top' | 'bottom' | 'middle';
  /** Middle only: the first row below the band. */
  readonly endRow?: number;
}

/** Where the face sits inside the speaker band, from its top: high enough that the captions
 * below sit under the chin, not on the mouth. */
const FACE_IN_BAND = 0.25;
/** The sandwich band is short: the face sits a little higher than its middle, chin and hands in. */
const FACE_IN_MIDDLE = 0.4;

/** The split on screen at `atMs`, if any. */
export function splitAt(windows: readonly SplitWindow[], atMs: number): SplitWindow | undefined {
  return windows.find((w) => atMs >= w.range.startMs && atMs < w.range.endMs);
}

/** The median face position over a source time range; the frame centre without one. */
export function medianAim(
  path: readonly FacePoint[],
  source: TimeRange,
): { readonly x: number; readonly y: number } {
  const inside = path.filter((p) => p.atMs >= source.startMs && p.atMs <= source.endMs);
  if (inside.length === 0) return { x: 0.5, y: 0.5 };
  const median = (values: number[]): number => {
    const sorted = values.sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? (sorted[mid] ?? 0.5)
      : ((sorted[mid - 1] ?? 0.5) + (sorted[mid] ?? 0.5)) / 2;
  };
  return { x: median(inside.map((p) => p.x)), y: median(inside.map((p) => p.y)) };
}

export interface BandFrame {
  readonly frame: Size;
  readonly source: Size;
  /** The frame's crop from encode's auto-reframe; absent is the centre cover-fit. */
  readonly crop?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** Rows the speaker part takes: the band between the seams, or the half. */
function bandHeight(win: SplitWindow, frameHeight: number): number {
  if (win.speakerHalf === 'middle') return (win.endRow ?? frameHeight) - win.row;
  return win.speakerHalf === 'top' ? win.row : frameHeight - win.row;
}

/** The rows to copy for one frame: from the aimed row, into the speaker half, whole pixels. */
export function splitBand(
  win: SplitWindow,
  at: BandFrame,
): { srcY: number; destY: number; height: number } {
  const isTop = win.speakerHalf === 'top';
  const isMiddle = win.speakerHalf === 'middle';
  const height = bandHeight(win, at.frame.height);
  const face =
    at.crop === undefined
      ? sourceToFrame(win.aim, at.source, at.frame)
      : sourceToCrop(win.aim, at.crop);
  const top = Math.round(face.y - height * (isMiddle ? FACE_IN_MIDDLE : FACE_IN_BAND));
  const srcY = Math.min(at.frame.height - height, Math.max(0, top));
  return { srcY, destY: isTop ? 0 : win.row, height };
}
