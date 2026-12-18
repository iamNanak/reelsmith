import type { Gradient, Highlight, Treatment, Wobble } from './caption-axes.js';
import { wipesSpoken, type PageMarks } from './caption-highlight.js';
import type { CaptionLayout } from './caption-layout.js';
import { entranceOf, type MotionClock } from './caption-motion.js';
import { markPad } from './caption-plates.js';
import { pillShapeOf, shapeSweep } from './caption-shape-pills.js';
import type { RunTilt, TextRun } from './caption-runs.js';

/** Adds a look's wipe, entrance, wobble tilt and emphasis gradient to its placed runs. */
export interface RunLooksLook {
  readonly fontPx: number;
  readonly highlightColor: string;
  readonly treatment: Treatment;
  readonly highlight: Highlight;
  readonly wobble?: Wobble;
  readonly emphasisGradient?: Gradient;
}

export interface RunLooksContext {
  readonly layout: CaptionLayout;
  readonly marks: PageMarks;
  readonly clock: MotionClock;
  /** The spoken unit's wipe, 0–1 (spokenWipe); undefined when nothing wipes. */
  readonly wipe: number | undefined;
}

/** Script glyphs reach this share of the size past their advance width. */
const OVERHANG = 0.03;

interface InkLook {
  readonly fontPx: number;
  readonly lineHeight: number;
  readonly treatment: Treatment;
  readonly highlight?: Highlight;
  readonly wobble?: Wobble;
  readonly stroke?: { readonly widthPx: number };
}

function tiltReach(look: InkLook, wobble: Wobble): number {
  const { fontPx } = look;
  const reach = ((fontPx * look.lineHeight) / 2) * Math.sin((wobble.deg * Math.PI) / 180);
  return Math.ceil(reach + fontPx * OVERHANG) + (look.stroke?.widthPx ?? 0);
}

/** Side margin for ink past advance widths: a tilted end word's reach, a glow's core, a blur-in's haze. */
export function inkMargin(look: InkLook): number {
  const tilt = look.wobble === undefined ? 0 : tiltReach(look, look.wobble);
  const { treatment, highlight } = look;
  const glow = treatment.kind === 'glow' ? Math.ceil(treatment.blurPx / 3) : 0;
  const haze = highlight?.kind === 'build' ? Math.ceil(highlight.blurPx ?? 0) : 0;
  return tilt + glow + haze;
}

/** The wobble's fixed pattern, as shares of its `deg` and `px`, by a word's place on its page. */
const TILTS = [-1, 0.6, -0.35, 0.85, -0.7, 0.45];
const NUDGES = [0.4, -0.7, 0.9, -0.3, 0.1, -0.8];

type Piece = CaptionLayout['lines'][number]['pieces'][number];

/** A placed run and the layout piece it came from. */
interface Placed {
  readonly run: TextRun;
  readonly piece: Piece;
}

function tiltOf({ run, piece }: Placed, ctx: RunLooksContext, wobble: Wobble): RunTilt {
  const order = Math.max(0, ctx.marks.order.indexOf(piece.unit));
  const { metrics } = ctx.layout;
  return {
    deg: Math.round(wobble.deg * (TILTS[order % TILTS.length] ?? 0) * 100) / 100,
    dy: Math.round(wobble.px * (NUDGES[order % NUDGES.length] ?? 0)),
    pivotX: run.x + piece.width / 2,
    pivotY: run.y + metrics.ascent - metrics.capHeight / 2,
  };
}

/** Looks whose bar or shape starts padX left of the word and sweeps across it. */
function barSweeps(highlight: Highlight): boolean {
  return highlight.kind === 'marker' || pillShapeOf(highlight) !== undefined;
}

/** The share of the text a wipe covers: a marker's bar or a shape starts padX left of the word. */
function textShare(look: RunLooksLook, wipe: number, width: number): number {
  const padX = barSweeps(look.highlight) ? (markPad(look)?.padX ?? 0) : 0;
  if (width <= 0) return wipe;
  const share = (wipe * (width + 2 * padX) - padX) / width;
  return Math.round(Math.min(1, Math.max(0, share)) * 1000) / 1000;
}

/** A key word's text darkens behind its growing highlighter or brush, stroke dropped there. */
function shapeSweepRun(piece: Piece, look: RunLooksLook, ctx: RunLooksContext) {
  const sweep = shapeSweep(piece.unit, look.highlight, ctx.marks.clock);
  if (sweep === undefined) return undefined;
  const width = Math.round(piece.width);
  const share = textShare(look, sweep, width);
  return { wipe: { color: look.highlightColor, share, width, bare: true as const } };
}

function spokenWipeRun(piece: Piece, look: RunLooksLook, ctx: RunLooksContext) {
  const { unit } = piece;
  const shaped = shapeSweepRun(piece, look, ctx);
  if (shaped !== undefined) return shaped;
  if (ctx.wipe === undefined || unit !== ctx.marks.spoken || !wipesSpoken(look.highlight)) {
    return {};
  }
  const width = Math.round(piece.width);
  const share = textShare(look, ctx.wipe, width);
  const wipe = { color: look.highlightColor, share, width };
  return { wipe: look.highlight.kind === 'marker' ? { ...wipe, bare: true as const } : wipe };
}

function looksOf(placed: Placed, look: RunLooksLook, ctx: RunLooksContext): TextRun {
  const { run, piece } = placed;
  const { unit } = piece;
  const enter = run.hidden === true ? undefined : entranceOf(look.highlight, unit, ctx.clock);
  const { emphasisGradient: gradient, wobble } = look;
  const graded = gradient !== undefined && unit.emphasis && unit !== ctx.marks.spoken;
  return {
    ...run,
    ...spokenWipeRun(piece, look, ctx),
    ...(enter === undefined ? {} : { enter }),
    ...(wobble === undefined ? {} : { tilt: tiltOf(placed, ctx, wobble) }),
    ...(graded ? { gradient: { ...gradient, width: Math.round(piece.width) } } : {}),
  };
}

/** Whether a look adds anything to its runs; when not, they are returned untouched. */
function decorates(look: RunLooksLook): boolean {
  const { highlight } = look;
  return (
    wipesSpoken(highlight) ||
    pillShapeOf(highlight) !== undefined ||
    highlight.kind === 'build' ||
    look.wobble !== undefined ||
    look.emphasisGradient !== undefined
  );
}

/** The runs, line by line as placeRuns made them, with what the look adds to each. */
export function decorateRuns(
  runs: readonly (readonly TextRun[])[],
  look: RunLooksLook,
  ctx: RunLooksContext,
): TextRun[][] {
  if (!decorates(look)) return runs.map((line) => [...line]);
  return runs.map((line, index) => {
    const pieces = ctx.layout.lines[index]?.pieces ?? [];
    return line.map((run, at) => {
      const piece = pieces[at];
      return piece === undefined ? run : looksOf({ run, piece }, look, ctx);
    });
  });
}
