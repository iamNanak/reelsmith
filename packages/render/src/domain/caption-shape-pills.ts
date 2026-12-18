import type { FrameRate } from '@reelsmith/schema';
import { ease, motionTiming } from '@reelsmith/viz';
import { DEFAULT_SHAPE_MS, type Highlight, type PillShape } from './caption-axes.js';
import { shownAtMs } from './caption-frame.js';
import { outlineBounds, shapeOutline, type Point } from './caption-shapes.js';
import type { CaptionUnit } from './caption-units.js';
import type { Rect } from './geometry.js';

/**
 * When and how a keyword pill look draws its hand-made shapes (highlighter, tape, brush) behind
 * key words. A shape grows in when its word is first said and stays for the rest of the page;
 * before that the word looks like any other emphasis word (its rest colour, with its stroke).
 * Pure; the shape outlines themselves come from caption-shapes.
 */

/** The frame's time and grid; without `atMs` (a still frame) every shape is fully grown. */
export interface ShapeClock {
  readonly rate?: FrameRate;
  readonly atMs?: number;
}

/**
 * What a page's marks carry for shapes: the frame's clock, only on a shaped look, so every
 * other look's marks stay exactly as they were.
 */
export function shapeMarks(highlight: Highlight, moment: ShapeClock): { clock?: ShapeClock } {
  if (pillShapeOf(highlight) === undefined) return {};
  const { atMs, rate } = moment;
  return {
    clock: { ...(atMs === undefined ? {} : { atMs }), ...(rate === undefined ? {} : { rate }) },
  };
}

/** A shaped key word's look: which shape and how long it takes to grow in. */
export interface PillShaping {
  readonly shape: PillShape;
  readonly ms: number;
}

/** The look's shape, only on a keyword pill that names one; undefined keeps the rounded pill. */
export function pillShapeOf(highlight: Highlight): PillShaping | undefined {
  if (highlight.kind !== 'keyword' || highlight.style !== 'pill') return undefined;
  if (highlight.shape === undefined) return undefined;
  return { shape: highlight.shape, ms: highlight.ms ?? DEFAULT_SHAPE_MS };
}

/**
 * Room a shaped look keeps around its pills, on every side: a tape corner tilts up or down by
 * at most this much, and a highlighter's lean and a brush's ripple stay inside it.
 */
export function shapeSlackPx(fontPx: number): number {
  return Math.round(fontPx * 0.1);
}

/** Tape is a strip laid over the word, so it reaches 0.2 em past each end (the mockup's pad). */
export function shapePadX(shape: PillShape, fontPx: number, padX: number): number {
  return shape === 'tape' ? Math.max(padX, Math.round(fontPx * 0.2)) : padX;
}

/** Shapes grow on the same ease-out as caption words enter: no overshoot. */
const GROW = motionTiming('caption-word').enter;

/**
 * How far a key word's shape has grown, 0–1, rounded to 1/1000: 0 until its word is first shown
 * (on the output frame grid when there is one), then eased over `ms`. 1 on a still frame.
 */
export function shapeProgress(unit: CaptionUnit, clock: ShapeClock, ms: number): number {
  if (clock.atMs === undefined || ms <= 0) return 1;
  const start = clock.rate === undefined ? unit.startMs : shownAtMs(clock.rate, unit.startMs);
  const t = Math.min(1, Math.max(0, (clock.atMs - start) / ms));
  return Math.round(Math.min(1, Math.max(0, ease(GROW, t))) * 1000) / 1000;
}

/** Highlighter and brush sweep across their word from the left; tape fades in whole. */
function sweeps(shape: PillShape): boolean {
  return shape !== 'tape';
}

/**
 * A sweeping key word's progress while its shape is part-grown (0 < p < 1), so its text can
 * take the shape's colour just behind the sweep; undefined otherwise.
 */
export function shapeSweep(
  unit: CaptionUnit,
  highlight: Highlight,
  clock: ShapeClock | undefined,
): number | undefined {
  const shaping = pillShapeOf(highlight);
  if (shaping === undefined || !unit.emphasis || !sweeps(shaping.shape)) return undefined;
  const progress = shapeProgress(unit, clock ?? {}, shaping.ms);
  return progress > 0 && progress < 1 ? progress : undefined;
}

/**
 * True while a shaped key word waits for its shape (or, for a sweep, until it has fully grown):
 * it keeps its rest colour and stroke, and a sweep's covered part is wiped (caption-run-looks).
 */
export function shapeWaits(
  unit: CaptionUnit,
  highlight: Highlight,
  clock: ShapeClock | undefined,
): boolean {
  const shaping = pillShapeOf(highlight);
  if (shaping === undefined || !unit.emphasis) return false;
  const progress = shapeProgress(unit, clock ?? {}, shaping.ms);
  return progress === 0 || shapeSweep(unit, highlight, clock) !== undefined;
}

/** The repaint key of a shaped look: every key word's grow; undefined for every other look. */
export function shapeKey(
  highlight: Highlight,
  units: readonly CaptionUnit[],
  clock: ShapeClock,
): string | undefined {
  const shaping = pillShapeOf(highlight);
  if (shaping === undefined) return undefined;
  const keyWords = units.filter((unit) => unit.emphasis);
  return keyWords.map((unit) => shapeProgress(unit, clock, shaping.ms)).join(',');
}

/** A pill as the highlight builds it, before any shape. */
interface PillPlate {
  readonly rect: Rect;
  readonly radiusPx: number;
  readonly color: string;
}

/** A pill turned into its shape; tape also fades in as it grows. */
export interface ShapedPlate extends PillPlate {
  readonly outline: readonly Point[];
  readonly opacity?: number;
}

/** Where the shapes grow: the frame's clock and the slack the look reserved. */
export interface ShapeContext {
  readonly clock: ShapeClock | undefined;
  readonly slackPx: number;
}

/**
 * Each key word's pill as its shape on this frame, or nothing while the shape has not started
 * (an empty outline). `seed` is the word's first word index, so each word's brush differs but
 * never changes between frames.
 */
export function shapedPlates(
  pills: readonly { readonly unit: CaptionUnit; readonly plate: PillPlate }[],
  shaping: PillShaping,
  ctx: ShapeContext,
): ShapedPlate[] {
  return pills.flatMap(({ unit, plate }) => {
    const progress = shapeProgress(unit, ctx.clock ?? {}, shaping.ms);
    const grow = { progress, seed: unit.words[0] ?? 0, slackPx: ctx.slackPx };
    const outline = shapeOutline(shaping.shape, plate.rect, grow);
    if (outline.length === 0) return [];
    const shapedPlate = { ...plate, outline };
    return [shaping.shape === 'tape' ? { ...shapedPlate, opacity: progress } : shapedPlate];
  });
}

/** The whole pixels a shape's outline covers: its bounds rounded outwards. */
export function outlineBox(outline: readonly Point[]): Rect {
  const bounds = outlineBounds(outline);
  const x = Math.floor(bounds.x);
  const y = Math.floor(bounds.y);
  const width = Math.ceil(bounds.x + bounds.width) - x;
  return { x, y, width, height: Math.ceil(bounds.y + bounds.height) - y };
}
