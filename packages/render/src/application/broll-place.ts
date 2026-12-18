import {
  BROLL_SPLIT_FIRST_CHANGE_MS,
  brollSources,
  canvasSize,
  splitRow,
  type BrollLayout,
  type Canvas,
  type PlanIssue,
} from '@reelsmith/schema';
import { cardBox, overlayBoxes, pickOverlayBox, splitBoxes } from '../domain/broll-layout.js';
import { runTiming, type RunTiming } from '../domain/broll-run.js';
import type { ScheduledBroll } from '../domain/broll-schedule.js';
import type { BrollStyle } from '../domain/broll-style.js';
import { scaled, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import { collagePlacement, type CollageRun, type CollageTiles } from './broll-collage.js';
import type { BrollSceneSetup } from './broll-scene.js';
import type { SplitCandidate } from './split-setup.js';

/** One scheduled B-roll laid out on this canvas, ready to draw. */
export interface PlacedBroll extends ScheduledBroll {
  /** The layout drawn: the plan's, or `card` when a split could not be drawn. */
  readonly layout: BrollLayout;
  /** Where the picture rests, in frame pixels. */
  readonly box: Rect;
  /** full-width: as wide as the box, letterbox trimmed, never past BROLL_MAX_UPSCALE. */
  readonly mode: 'cover' | 'contain' | 'full-width';
  readonly clip?: Rect;
  readonly radiusPx?: number;
  readonly border?: { readonly color: string; readonly widthPx: number };
  /** Card only: how dark the footage around it goes. */
  readonly dimOpacity?: number;
  /** What fills the box under a picture with see-through parts. */
  readonly backdrop: 'black' | 'blur' | 'card' | 'white' | 'none';
  readonly speakerHalf?: 'top' | 'bottom';
  /** A run (extraPaths): the art keys (brollSources) shown one at a time, and their holds. */
  readonly run?: { readonly sources: readonly string[]; readonly timing: RunTiming };
  /** A collage: its pictures shown together, each in its own cell (ADR 0019). */
  readonly tiles?: CollageTiles;
}

/** How one layout sits on the canvas, without its timing. */
export type BrollPlacement = Omit<PlacedBroll, keyof ScheduledBroll | 'layout'>;

export interface PlacementInput {
  readonly layout: FrameLayout;
  readonly canvas: Canvas;
  readonly style: BrollStyle;
  readonly captionBox?: Rect;
}

function frameRect(layout: FrameLayout): Rect {
  return { x: 0, y: 0, width: layout.size.width, height: layout.size.height };
}

/** The card: the style's box for this canvas, framed, rounded, over the dimmed footage. */
export function cardPlacement(input: PlacementInput): BrollPlacement {
  const { layout, canvas, style, captionBox } = input;
  const { card } = style;
  const box = cardBox({
    layout,
    canvas,
    card,
    ...(captionBox === undefined ? {} : { captionBox }),
  });
  return {
    box,
    mode: 'cover',
    radiusPx: scaled(layout, card.radiusPx),
    border: { color: card.frame.color, widthPx: scaled(layout, card.frame.widthPx) },
    dimOpacity: card.dimOpacity,
    backdrop: 'card',
  };
}

/** The overlay box: the named place, or on `auto` the one the speaker leaves clearer. */
export function overlayPlacement(
  input: PlacementInput,
  choice: { position: 'auto' | 'upper' | 'lower'; speakers: readonly Rect[] },
): BrollPlacement {
  const { layout, style, captionBox } = input;
  const look = style.overlay;
  const boxes = overlayBoxes({ layout, look, ...(captionBox === undefined ? {} : { captionBox }) });
  const box = pickOverlayBox(boxes, choice);
  return { box, mode: 'cover', radiusPx: scaled(layout, look.radiusPx), backdrop: 'none' };
}

/** The picture half of a split at `row`; the footage half is the split band. */
export function splitPlacement(
  input: PlacementInput,
  split: { row: number; layout: 'split-top' | 'split-bottom' },
): BrollPlacement {
  const { picture, speakerHalf } = splitBoxes(input.layout.size, split.row, split.layout);
  return { box: picture, clip: picture, mode: 'cover', backdrop: 'none', speakerHalf };
}

/** Full, fit and cutout fill the frame; only full sits on black. */
export function wholeFramePlacement(
  input: PlacementInput,
  layout: 'full' | 'fit' | 'cutout',
): BrollPlacement {
  const box = frameRect(input.layout);
  if (layout === 'fit') return { box, mode: 'contain', backdrop: 'blur' };
  // A cutout keeps its alpha (0014): the footage shows through a see-through picture.
  if (layout === 'cutout') return { box, mode: 'cover', backdrop: 'none' };
  return { box, mode: 'cover', backdrop: 'black' };
}

/** The area a sequence picture sits in: the frame above the captions when they sit low. */
function sequenceArea(input: PlacementInput): Rect {
  const whole = frameRect(input.layout);
  const top = input.captionBox?.y;
  if (top === undefined || top < whole.height / 2) return whole;
  return { ...whole, height: top };
}

/** A sequence: one picture at a time, full width on white, above the captions (R31). */
export function sequencePlacement(input: PlacementInput): BrollPlacement {
  return { box: sequenceArea(input), mode: 'full-width', backdrop: 'white' };
}

/** A collage: 2 to 4 pictures in a grid above low captions, on black over the frame (ADR 0019). */
export function collagePlacementOf(input: PlacementInput, run: CollageRun): BrollPlacement {
  const look = { layout: input.layout, style: input.style, frame: frameRect(input.layout) };
  return collagePlacement({ ...look, area: sequenceArea(input) }, run);
}

/** A collage item's pictures and window. */
function collageRunOf(s: Pick<ScheduledBroll, 'item' | 'startMs' | 'endMs'>): CollageRun {
  const sources = brollSources(s.item).map((source) => source.key);
  return { sources, windowMs: s.endMs - s.startMs, holdMs: s.item.holdMs };
}

/** The pictures of an item with extraPaths, taking turns over its window. */
export function runOf(
  s: Pick<ScheduledBroll, 'item' | 'startMs' | 'endMs'>,
  layout: BrollLayout,
): PlacedBroll['run'] {
  const sources = brollSources(s.item).map((source) => source.key);
  if (sources.length < 2) return undefined;
  const timing = runTiming({
    count: sources.length,
    windowMs: s.endMs - s.startMs,
    ...(s.item.holdMs === undefined ? {} : { holdMs: s.item.holdMs }),
    // The opening split changes its top picture by 2 s, so the hook never reads as a still.
    ...(layout === 'split-top' ? { firstMaxMs: BROLL_SPLIT_FIRST_CHANGE_MS } : {}),
  });
  return { sources, timing };
}

function splitFallback(s: ScheduledBroll): PlanIssue {
  return {
    severity: 'warning',
    code: 'BROLL_SPLIT_FALLBACK',
    path: `broll[${String(s.index)}]`,
    message: `The captions sit in the top half, so split B-roll "${s.item.id}" is drawn as a card instead.`,
    hint: 'Move the captions lower, or use another layout for this B-roll.',
  };
}

type Placed = { placed: PlacedBroll; split?: SplitCandidate; issue?: PlanIssue };

/** A split, or the card when this canvas or the captions leave no split row. */
function placeSplit(
  s: ScheduledBroll,
  input: PlacementInput & { aim: { x: number; y: number } },
  layout: 'split-top' | 'split-bottom',
): Placed {
  const size = canvasSize(input.canvas);
  const row = splitRow(size, input.captionBox?.y);
  if (row === undefined) {
    const placed = { ...s, layout: 'card' as const, ...cardPlacement(input) };
    // A canvas that never splits is warned per canvas by validateBroll; here only the captions.
    return splitRow(size) === undefined ? { placed } : { placed, issue: splitFallback(s) };
  }
  const where = splitPlacement(input, { row, layout });
  const range = { startMs: s.startMs, endMs: s.endMs };
  const split: SplitCandidate = {
    range,
    aim: input.aim,
    speakerHalf: where.speakerHalf ?? 'bottom',
  };
  // Splits cut in and out hard, like split visuals: the footage band has no fade, so a picture
  // fading in over the empty half would show black (final review I4). The entry sound stays.
  const run = runOf(s, layout);
  const placed = { ...s, entryMs: 0, exitMs: 0, layout, ...where };
  return { placed: run === undefined ? placed : { ...placed, run }, split };
}

/** A sequence (one picture at a time) or a collage (all together in a grid). */
function placeMany(
  s: ScheduledBroll,
  input: PlacementInput,
  layout: 'sequence' | 'collage',
): PlacedBroll {
  if (layout === 'collage') return { ...s, layout, ...collagePlacementOf(input, collageRunOf(s)) };
  const run = runOf(s, layout);
  const placed = { ...s, layout, ...sequencePlacement(input) };
  return run === undefined ? placed : { ...placed, run };
}

function placeOne(s: ScheduledBroll, input: PlacementInput & { scene: BrollSceneSetup }): Placed {
  const { id, position } = s.item;
  const layout = s.item.layout;
  switch (layout) {
    case 'card':
      return { placed: { ...s, layout, ...cardPlacement(input) } };
    case 'overlay': {
      const speakers = input.scene.speakers.get(id) ?? [];
      const where = overlayPlacement(input, { position: position ?? 'auto', speakers });
      return { placed: { ...s, layout, ...where } };
    }
    case 'split-top':
    case 'split-bottom': {
      const aim = input.scene.aims.get(id) ?? { x: 0.5, y: 0.5 };
      return placeSplit(s, { ...input, aim }, layout);
    }
    case 'sequence':
    case 'collage':
      return { placed: placeMany(s, input, layout) };
    default:
      return { placed: { ...s, layout, ...wholeFramePlacement(input, layout) } };
  }
}
/**
 * Lays out every scheduled B-roll on this canvas once the captions are known (decision 0014).
 * Splits become split windows for the footage passes, or a card with BROLL_SPLIT_FALLBACK
 * when the captions sit in the top half.
 */
export function placeBroll(input: PlacementInput & { scene: BrollSceneSetup }): {
  placed: PlacedBroll[];
  splits: SplitCandidate[];
  issues: PlanIssue[];
} {
  const all = input.scene.scheduled.map((s) => placeOne(s, input));
  return {
    placed: all.map((one) => one.placed),
    splits: all.flatMap((one) => (one.split === undefined ? [] : [one.split])),
    issues: all.flatMap((one) => (one.issue === undefined ? [] : [one.issue])),
  };
}
