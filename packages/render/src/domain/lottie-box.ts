import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isObject, objectsIn, stringField, type JsonObject } from './lottie-json.js';

/**
 * `box:<name>` plates (hook cards): a shape layer holding exactly one rectangle (`rc`), drawn
 * behind a line of text. The engine changes only the rectangle's width so the plate hugs the
 * text; height, corner radius, position and motion stay as designed. A Lottie rectangle is
 * centred on its own `p`, so a plate stays centred while its width changes (verified in
 * Skottie by canvaskit-box-spike.test.ts).
 *
 * Sizing rule: the designer draws each plate around a placeholder text at the designed size.
 * The caller measures that placeholder (`designedTextWidthPx`) and the real text
 * (`textWidthPx`), both with the same font and in the same design pixels as the rectangle:
 *
 *     padding  = designed rectangle width − designedTextWidthPx
 *     newWidth = max(0, textWidthPx + padding)
 *
 * A keyframed size (a plate that grows in) is scaled proportionally: every keyframe's width is
 * multiplied by newWidth / designed width, where the designed width is the widest keyframe
 * (the settled plate). The layer and its groups are assumed unscaled (100%), so rectangle
 * units are design pixels. `'hidden'` sets the layer's opacity to 0 (clean in Skottie; also
 * hides strokes, which a zero width would not).
 *
 * `trimHeightPx` (a `box:block` plate with fewer lines than designed): the plate is designed
 * around all `maxLines` lines, and the engine fills lines from the top, so it loses the unused
 * lines' height from its bottom edge: every height shrinks by `trimHeightPx` and the rectangle's
 * centre moves up by half of it, keeping the top edge and the padding as designed.
 */
export type BoxFit =
  | {
      readonly textWidthPx: number;
      readonly designedTextWidthPx: number;
      /** Height to remove from the bottom edge, design px (`box:block` only); default 0. */
      readonly trimHeightPx?: number;
    }
  | 'hidden';

export interface BoxSite {
  readonly kind: 'box';
  readonly name: string;
  readonly layer: JsonObject;
  /** The rectangle's size property `s`: `{ a: 0, k: [w, h] }` or keyframed. */
  readonly size: JsonObject;
  /** The rectangle's centre property `p`, when it has one. */
  readonly centre?: JsonObject;
}

const SHAPE_LAYER = 4;

function rectangles(shapes: readonly JsonObject[]): JsonObject[] {
  return shapes.flatMap((shape) => {
    if (shape.ty === 'gr') return rectangles(objectsIn(shape.it));
    return shape.ty === 'rc' ? [shape] : [];
  });
}

function invalid(name: string, problem: string): EngineError {
  return engineError(
    'TEMPLATE_INVALID',
    `Layer "box:${name}" ${problem}.`,
    'A box: layer is a shape layer with exactly one rectangle (no other paths).',
  );
}

/** The plate site of `layer` when it is named `box:<name>`; [] for any other layer. */
export function boxSites(layer: JsonObject): Result<BoxSite[], EngineError> {
  const name = stringField(layer, 'nm');
  if (name?.startsWith('box:') !== true) return ok([]);
  const short = name.slice('box:'.length);
  if (layer.ty !== SHAPE_LAYER) return err(invalid(short, 'is not a shape layer'));
  const found = rectangles(objectsIn(layer.shapes));
  const [rect] = found;
  if (found.length !== 1 || rect === undefined || !isObject(rect.s)) {
    return err(invalid(short, `has ${String(found.length)} rectangles, not 1`));
  }
  const centre = isObject(rect.p) ? { centre: rect.p } : {};
  return ok([{ kind: 'box', name: short, layer, size: rect.s, ...centre }]);
}

/** Every numeric pair in a property: the static value, or each keyframe's s/e. */
function numberPairs(size: JsonObject): number[][] {
  const pairs = size.a === 1 ? objectsIn(size.k).flatMap((key) => [key.s, key.e]) : [size.k];
  return pairs.filter(
    (pair): pair is number[] =>
      Array.isArray(pair) && pair.every((value) => typeof value === 'number'),
  );
}

export function validBoxFit(fit: BoxFit): boolean {
  if (fit === 'hidden') return true;
  const widths = [fit.textWidthPx, fit.designedTextWidthPx, fit.trimHeightPx ?? 0];
  return widths.every((width) => Number.isFinite(width) && width >= 0);
}

function hide(layer: JsonObject): void {
  const transform = isObject(layer.ks) ? layer.ks : {};
  layer.ks = { ...transform, o: { a: 0, k: 0 } };
}

/** Shortens the plate from its bottom edge: heights shrink, the centre moves up by half. */
function trimBottom(site: BoxSite, trimHeightPx: number): void {
  if (trimHeightPx <= 0) return;
  for (const pair of numberPairs(site.size)) pair[1] = Math.max(0, (pair[1] ?? 0) - trimHeightPx);
  for (const pair of site.centre === undefined ? [] : numberPairs(site.centre)) {
    pair[1] = (pair[1] ?? 0) - trimHeightPx / 2;
  }
}

/** The plate's designed width: its widest size keyframe (the settled plate), design px. */
export function designedBoxWidth(site: BoxSite): number {
  return Math.max(0, ...numberPairs(site.size).map((pair) => pair[0] ?? 0));
}

/** Resizes (or hides) one plate in place, following the sizing rule above. */
export function fitBox(site: BoxSite, fit: BoxFit): void {
  if (fit === 'hidden') {
    hide(site.layer);
    return;
  }
  const pairs = numberPairs(site.size);
  const designed = designedBoxWidth(site);
  const width = Math.max(0, fit.textWidthPx + designed - fit.designedTextWidthPx);
  for (const pair of pairs) {
    const designedWidth = pair[0] ?? 0;
    pair[0] = designedWidth === designed ? width : (designedWidth * width) / designed;
  }
  trimBottom(site, fit.trimHeightPx ?? 0);
}
