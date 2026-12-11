import {
  BROLL_GRID_SWAP_MS,
  brollSources,
  canvasSize,
  splitRow,
  type BrollItem,
  type BrollLayout,
  type Canvas,
  type PlanIssue,
} from '@reelsmith/schema';
import { cardBox, overlayBoxes, pickOverlayBox, splitBoxes } from '../domain/broll-layout.js';
import { gridCells, sandwichCells, sandwichRows } from '../domain/broll-multi.js';
import type { ScheduledBroll } from '../domain/broll-schedule.js';
import type { BrollStyle } from '../domain/broll-style.js';
import { scaled, type FrameLayout } from '../domain/frame-layout.js';
import type { Rect } from '../domain/geometry.js';
import type { BrollSceneSetup } from './broll-scene.js';
import type { SplitCandidate } from './split-setup.js';

/** One scheduled B-roll laid out on this canvas, ready to draw. */
export interface PlacedBroll extends ScheduledBroll {
  /** The layout drawn: the plan's, or `card` when a split could not be drawn. */
  readonly layout: BrollLayout;
  /** Where the picture rests, in frame pixels. */
  readonly box: Rect;
  readonly mode: 'cover' | 'contain';
  readonly clip?: Rect;
  readonly radiusPx?: number;
  readonly border?: { readonly color: string; readonly widthPx: number };
  /** Card only: how dark the footage around it goes. */
  readonly dimOpacity?: number;
  /** What fills the box under a picture with see-through parts. */
  readonly backdrop: 'black' | 'blur' | 'card' | 'none';
  readonly speakerHalf?: 'top' | 'bottom';
  /** Sandwich and grid: the picture boxes, in order. */
  readonly cells?: readonly Rect[];
  /** Sandwich and grid: the art keys (brollSources) that take turns in the cells. */
  readonly sources?: readonly string[];
  /** Grid: ms each shot holds before the cells swap. */
  readonly swapMs?: number;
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

/** The grid: cells over the whole frame, the shots taking turns every `swapMs`. */
export function gridPlacement(input: PlacementInput, item: BrollItem): BrollPlacement {
  const cells = gridCells(input.layout.size, item.cells ?? 4);
  const sources = brollSources(item).map((source) => source.key);
  const swapMs = item.swapMs ?? BROLL_GRID_SWAP_MS;
  return { box: frameRect(input.layout), mode: 'cover', backdrop: 'none', cells, sources, swapMs };
}

/** The sandwich: a picture above and below the speaker band, the lower seam on the caption. */
export function sandwichPlacement(input: PlacementInput, item: BrollItem): BrollPlacement {
  const rows = sandwichRows(input.layout.size, input.captionBox);
  const cells = sandwichCells(input.layout.size, rows);
  const sources = brollSources(item).map((source) => source.key);
  return { box: frameRect(input.layout), mode: 'cover', backdrop: 'none', cells, sources };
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
  return { placed: { ...s, entryMs: 0, exitMs: 0, layout, ...where }, split };
}

/** A sandwich, or the card on a canvas that cannot split (16:9, 4:5, 4:3). */
function placeSandwich(
  s: ScheduledBroll,
  input: PlacementInput & { aim: { x: number; y: number } },
): Placed {
  if (splitRow(canvasSize(input.canvas)) === undefined) {
    return { placed: { ...s, layout: 'card' as const, ...cardPlacement(input) } };
  }
  const where = sandwichPlacement(input, s.item);
  const rows = sandwichRows(input.layout.size, input.captionBox);
  const split: SplitCandidate = {
    range: { startMs: s.startMs, endMs: s.endMs },
    aim: input.aim,
    speakerHalf: 'middle',
    fixedRow: rows.bandTop,
    endRow: rows.bandEnd,
  };
  // Hard cut in and out, like the splits: the band has no fade (final review I4).
  return { placed: { ...s, entryMs: 0, exitMs: 0, layout: 'sandwich', ...where }, split };
}

type MultiLayout = 'grid' | 'sandwich';
type SingleLayout = Exclude<BrollLayout, MultiLayout>;

function placeMulti(
  s: ScheduledBroll,
  input: PlacementInput & { scene: BrollSceneSetup },
  layout: MultiLayout,
): Placed {
  if (layout === 'grid') return { placed: { ...s, layout, ...gridPlacement(input, s.item) } };
  return placeSandwich(s, { ...input, aim: input.scene.aims.get(s.item.id) ?? { x: 0.5, y: 0.5 } });
}

function placeOne(s: ScheduledBroll, input: PlacementInput & { scene: BrollSceneSetup }): Placed {
  const { layout } = s.item;
  if (layout === 'grid' || layout === 'sandwich') return placeMulti(s, input, layout);
  return placeSingle(s, input, layout);
}

function placeSingle(
  s: ScheduledBroll,
  input: PlacementInput & { scene: BrollSceneSetup },
  layout: SingleLayout,
): Placed {
  const { id, position } = s.item;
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
