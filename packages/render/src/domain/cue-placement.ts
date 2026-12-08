import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { FaceSample } from './face-path.js';
import type { Rect } from './geometry.js';
import { isObject, numberField, type JsonObject } from './lottie-json.js';

/**
 * Places a cue (the Billboard word) from the speaker's head instead of the template's fixed
 * height, so a close-up's head overlaps the word a little but never hides it. A style opts in
 * per slot with `x-reelsmith.placement: { "to": "head", "overlapPx": 60 }`: the template's text
 * baseline lands `overlapPx` design pixels below the top of the head. Only the whole cue moves,
 * up or down; its size, motion and colour stay as designed.
 */
export interface CuePlacement {
  readonly to: 'head';
  /** Design pixels the head reaches over the word's baseline (0 = baseline on the head top). */
  readonly overlapPx: number;
}

/**
 * A face box covers brows to chin; hair or a hijab rises above it. Measured against the person
 * mask on the golden clips (face box top minus mask top, in face heights, median of 24–30
 * frames): 0.33 for short hair (fillers-pauses-02), 0.51 for a hijab (talking-head-01). The
 * share is their midpoint, so either head is off by at most 0.09 face heights (about 50 px on a
 * close-up), which the overlap absorbs.
 */
export const HEAD_ROOM_SHARE = 0.42;

/** The word's top keeps this share of the frame height clear (77 px on 1920): app headers. */
const TOP_MARGIN_SHARE = 0.04;

function invalid(slot: string): EngineError {
  return engineError(
    'SLOT_SCHEMA_INVALID',
    `Slot "${slot}": x-reelsmith.placement must be { "to": "head", "overlapPx": <number ≥ 0> }.`,
  );
}

/** The optional placement field of a binder note. */
export function readPlacement(
  slot: string,
  note: JsonObject,
): Result<CuePlacement | undefined, EngineError> {
  const placement = note.placement;
  if (placement === undefined) return ok(undefined);
  if (!isObject(placement) || placement.to !== 'head') return err(invalid(slot));
  const overlapPx = numberField(placement, 'overlapPx');
  if (overlapPx === undefined || overlapPx < 0) return err(invalid(slot));
  return ok({ to: 'head', overlapPx });
}

/** The top of the head, as a fraction of the source height, from one face box. */
export function headTopOf(box: { readonly y: number; readonly h: number }): number {
  return box.y - HEAD_ROOM_SHARE * box.h;
}

export function median(values: readonly number[]): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return undefined;
  if (sorted.length % 2 === 1) return sorted[mid];
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Where the baseline may go on the frame, in frame pixels. */
export interface BaselineRange {
  readonly min: number;
  readonly max: number;
}

export interface RangeInput {
  readonly safeBox: Rect;
  readonly frameHeight: number;
  /** How far the word reaches above its baseline, frame pixels. */
  readonly ascentPx: number;
  /** Top of the caption block (two lines); absent when the reel has no captions. */
  readonly captionTopPx?: number;
  /** Room kept between the baseline and the caption block or safe box bottom. */
  readonly gapPx: number;
}

/** The word's top stays below a top margin; its baseline stays above the caption block. */
export function baselineRange(input: RangeInput): BaselineRange {
  const { safeBox } = input;
  const top = safeBox.y + Math.ceil(input.frameHeight * TOP_MARGIN_SHARE);
  const bottom = input.captionTopPx ?? safeBox.y + safeBox.height;
  return { min: top + input.ascentPx, max: bottom - input.gapPx };
}

/** The face samples while one cue shows. */
export interface CueWindow {
  readonly samples: readonly FaceSample[];
  /** Output ms the cue is on screen. */
  readonly fromMs: number;
  readonly toMs: number;
  /** Source ms → output ms; undefined inside a cut. */
  readonly toOutputMs: (sourceMs: number) => number | undefined;
}

export interface BaselineRule {
  /** Frame pixels. */
  readonly overlapPx: number;
  readonly range: BaselineRange;
  /**
   * A source row (fraction of the source height) seen at a source moment → frame row, through
   * the way that moment's frame was cut (the reframe crop, else the centre cover-fit).
   */
  readonly sourceToRow: (y: number, sourceMs: number) => number | undefined;
}

/** The head tops while the cue shows, as frame rows. */
function headRowsIn(window: CueWindow, rule: BaselineRule): number[] {
  return window.samples.flatMap(({ atMs, box }) => {
    const at = window.toOutputMs(atMs);
    if (box === undefined || at === undefined || at < window.fromMs || at > window.toMs) return [];
    const row = rule.sourceToRow(headTopOf(box), atMs);
    return row === undefined ? [] : [row];
  });
}

/**
 * The frame row for the cue's baseline: one position per cue (the median head top on the
 * frame while it shows, so the word never jitters), `overlapPx` below it, kept inside the
 * range. Undefined when no face was seen then, or the range is empty: the cue keeps the
 * template's place.
 */
export function cueBaselineY(window: CueWindow, rule: BaselineRule): number | undefined {
  const head = median(headRowsIn(window, rule));
  const { min, max } = rule.range;
  if (head === undefined || min > max) return undefined;
  return Math.min(max, Math.max(min, head + rule.overlapPx));
}
