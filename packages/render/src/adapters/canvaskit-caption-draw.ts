import type { Canvas, ImageFilter, Paint } from 'canvaskit-wasm';
import type { Plate } from '../domain/caption-plates.js';
import type { Point } from '../domain/caption-shapes.js';
import type { CaptionPaint, CaptionShadow, CaptionStroke } from '../domain/caption-paint.js';
import type { TextRun } from '../domain/caption-runs.js';
import type { CkStage } from './canvaskit-runtime.adapter.js';

/**
 * What caption treatments draw around the text with CanvasKit: the fixed shadow presets and
 * the opaque rounded plates of the box treatment. The engine owns these numbers; styles only
 * pick a treatment kind.
 */

/** '#RRGGBB' or '#RRGGBBAA'. */
export function hexColor(stage: CkStage, hex: string) {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const alpha = hex.length === 9 ? Number.parseInt(hex.slice(7), 16) / 255 : 1;
  return stage.ck.Color((value >> 16) & 255, (value >> 8) & 255, value & 255, alpha);
}

const SHADOWS = {
  soft: { alpha: 0.6, offset: [0, 4], blurRadius: 10 },
  strong: { alpha: 0.9, offset: [0, 6], blurRadius: 18 },
} as const;

/** The paragraph text-style shadows for one shadow kind; `none` has none. */
export function captionShadows(stage: CkStage, kind: CaptionShadow) {
  if (kind === 'none') return [];
  if (typeof kind === 'object') {
    // A wide halo and a tight core, so the glow reads as light rather than as a shadow.
    const color = hexColor(stage, kind.glow);
    return [
      { color, offset: [0, 0], blurRadius: kind.blurPx },
      { color, offset: [0, 0], blurRadius: Math.max(1, kind.blurPx / 3) },
    ];
  }
  const { alpha, offset, blurRadius } = SHADOWS[kind];
  return [{ color: stage.ck.Color(0, 0, 0, alpha), offset: [...offset], blurRadius }];
}

/** A plate's colour, its alpha scaled by the plate's opacity (tape fading in). */
function plateColor(stage: CkStage, plate: Plate) {
  const color = hexColor(stage, plate.color);
  if (plate.opacity !== undefined) color[3] = (color[3] ?? 1) * plate.opacity;
  return color;
}

/** A key-word shape: its outline as one closed, filled polygon. */
function drawOutline(
  stage: CkStage,
  canvas: Canvas,
  { outline, paint }: { readonly outline: readonly Point[]; readonly paint: Paint },
): void {
  if (outline.length === 0) return;
  const builder = new stage.ck.PathBuilder();
  builder.addPolygon(
    outline.flatMap((point) => [point.x, point.y]),
    true,
  );
  const path = builder.detach();
  canvas.drawPath(path, paint);
  path.delete();
  builder.delete();
}

/**
 * Every plate before any caption text is drawn: a filled rounded rectangle, or for a key-word
 * shape its outline filled instead.
 */
export function drawPlates(stage: CkStage, canvas: Canvas, plates: readonly Plate[]): void {
  const { ck } = stage;
  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  for (const plate of plates) {
    paint.setColor(plateColor(stage, plate));
    if (plate.outline !== undefined) {
      drawOutline(stage, canvas, { outline: plate.outline, paint });
      continue;
    }
    const { x, y, width, height } = plate.rect;
    const rect = ck.XYWHRect(x, y, width, height);
    canvas.drawRRect(ck.RRectXY(rect, plate.radiusPx, plate.radiusPx), paint);
  }
  paint.delete();
}

/** One text layer to draw: a run as an outline (with `stroke`) or a fill, and its shadow. */
export interface RunLayer {
  readonly run: TextRun & { readonly stroke: CaptionStroke | undefined };
  readonly shadow: CaptionShadow;
}

/**
 * The order caption text is drawn in. Every outline first, so one word's outline never covers
 * its neighbour's fill, then every fill; the shadow goes on the lowest layer only, so it is
 * never drawn twice. Popped runs come after all the others, outline then fill, so a popped word
 * sits on top of its neighbours.
 */
export function runLayers(paint: CaptionPaint): RunLayer[] {
  const { stroke } = paint;
  const layers = (runs: readonly TextRun[]): RunLayer[] => {
    // Text on a pill has no outline: a dark stroke under dark text merges the letters.
    const outlined = runs.filter((run) => run.onPill !== true);
    const outlines = stroke === undefined ? [] : outlined.map((run) => ({ ...run, stroke }));
    const fills = runs.map((run) => ({ ...run, stroke: undefined }));
    return [...outlines, ...fills].map((run) => {
      const lowest = stroke === undefined || run.stroke !== undefined;
      return { run, shadow: lowest ? paint.shadow : 'none' };
    });
  };
  // A reveal look's unsaid units are laid out in place but not drawn (their plates still are).
  const drawn = paint.runs.filter((run) => run.hidden !== true);
  const still = drawn.filter((run) => run.pop === undefined);
  const popped = drawn.filter((run) => run.pop !== undefined);
  return [...layers(still), ...layers(popped)];
}

function moves(run: TextRun): boolean {
  const scaled = run.pop !== undefined && run.pop.scale !== 1;
  return scaled || run.tilt !== undefined || run.enter !== undefined;
}

/** The run's own transform: its entrance drop, its wobble, then its pop about its pivot. */
function transform(canvas: Canvas, run: TextRun): void {
  const { pop, tilt, enter } = run;
  if (enter !== undefined) canvas.translate(0, enter.dy);
  if (tilt !== undefined) {
    canvas.translate(0, tilt.dy);
    canvas.rotate(tilt.deg, tilt.pivotX, tilt.pivotY);
  }
  if (pop === undefined || pop.scale === 1) return;
  canvas.translate(pop.pivotX, pop.pivotY);
  canvas.scale(pop.scale, pop.scale);
  canvas.translate(-pop.pivotX, -pop.pivotY);
}

/** A blur-in word's remaining blur as a Gaussian with `px` as its sigma (CSS blur()); none at 0. */
function blurFilter(stage: CkStage, px: number): ImageFilter | undefined {
  if (px <= 0) return undefined;
  return stage.ck.ImageFilter.MakeBlur(px, px, stage.ck.TileMode.Decal, null);
}

/** Draws the run moved as it moves (entrance, wobble, pop), in a layer while it fades in. */
export function drawMoved(
  { stage, canvas }: { readonly stage: CkStage; readonly canvas: Canvas },
  run: TextRun,
  draw: () => void,
): void {
  if (!moves(run)) {
    draw();
    return;
  }
  canvas.save();
  transform(canvas, run);
  const alpha = run.enter?.alpha ?? 1;
  if (alpha < 1) {
    const paint = new stage.ck.Paint();
    paint.setAlphaf(alpha);
    const blur = blurFilter(stage, run.enter?.blurPx ?? 0);
    if (blur !== undefined) paint.setImageFilter(blur);
    canvas.saveLayer(paint);
    paint.delete();
    blur?.delete();
  }
  draw();
  if (alpha < 1) canvas.restore();
  canvas.restore();
}
