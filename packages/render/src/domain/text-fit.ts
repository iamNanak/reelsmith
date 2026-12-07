import { isObject, numberField, objectsIn, stringField, type JsonObject } from './lottie-json.js';
import { collectSlotSites } from './lottie-layers.js';
import { graphemeCount } from './scripts.js';

/**
 * Shrinks a filled slot's text so it fits its box: a long featured word ("collaboration")
 * must not run off the card. Only the text document's size `s` and line height `lh` change,
 * by the same factor, and only ever down; position, motion and colour stay as designed. Pure:
 * the width comes from `measure`, which shapes with the font file Skottie will use.
 */
export interface TextFitRule {
  /** Box width for point text (`x-reelsmith.fitWidthPx`); box text uses its own `sz[0]`. */
  readonly fitWidthPx?: number;
  /** Smallest size to shrink to (`x-reelsmith.minSizePx`); default half the designed size. */
  readonly minSizePx?: number;
}

/** Shaped width in px of one line of `text` in the Lottie font `fontName` at `sizePx`. */
export type MeasureCueText = (request: {
  text: string;
  fontName: string;
  sizePx: number;
}) => number;

export interface TextOverflow {
  /** The text layer without `slot:`, e.g. 'hero'. */
  readonly layer: string;
  readonly text: string;
  /** The size it is drawn at: the floor. */
  readonly sizePx: number;
}

export interface FitResult {
  readonly lottie: unknown;
  /** Texts still too wide at the floor size; they are drawn at the floor. */
  readonly overflows: readonly TextOverflow[];
}

/** Lottie text documents end lines with \r (some exporters use \n). */
const LINE_BREAK = /\r\n|\r|\n/u;
const SPACES = /\s+/u;

/**
 * The floor: `minSizePx` (default half the designed size), never below the design canvas's
 * readable minimum (`minTextPx`: 77 px on a 1080×1920 design) or above the designed size.
 */
export function fitFloor(
  designedPx: number,
  limits: { minSizePx?: number; minTextPx: number },
): number {
  return Math.min(designedPx, Math.max(limits.minTextPx, limits.minSizePx ?? designedPx / 2));
}

/**
 * The size that makes `widthAt(size)` fit `boxPx`: the designed size if it already fits, else
 * the size scaled by box / width, stepped down 1 px at a time while shaping still overflows,
 * never below the floor. `overflow` is true when even the floor is too wide.
 */
export function planFit(input: {
  designedPx: number;
  boxPx: number;
  floorPx: number;
  widthAt: (sizePx: number) => number;
}): { sizePx: number; overflow: boolean } {
  const { designedPx, boxPx, floorPx, widthAt } = input;
  const width = widthAt(designedPx);
  if (width <= boxPx) return { sizePx: designedPx, overflow: false };
  let sizePx = Math.max(floorPx, Math.floor((designedPx * boxPx * 100) / width) / 100);
  while (sizePx > floorPx && widthAt(sizePx) > boxPx) sizePx = Math.max(floorPx, sizePx - 1);
  return { sizePx, overflow: widthAt(sizePx) > boxPx };
}

/**
 * What must fit on one line. Point text: each line as written. Box text: each word, because
 * Skottie wraps box text at spaces by itself; only a word wider than the box overflows.
 */
function pieces(text: string, boxText: boolean): string[] {
  const lines = text.split(LINE_BREAK);
  return boxText ? lines.flatMap((line) => line.split(SPACES)).filter((w) => w !== '') : lines;
}

interface DocContext {
  readonly rule: TextFitRule;
  readonly measure: MeasureCueText;
  readonly minTextPx: number;
}

function boxWidth(doc: JsonObject, rule: TextFitRule): number | undefined {
  const box = Array.isArray(doc.sz) ? (doc.sz[0] as unknown) : undefined;
  return typeof box === 'number' && box > 0 ? box : rule.fitWidthPx;
}

/** Lottie's `ca: 1` (all caps) makes Skottie draw the text upper-cased; measure what it draws. */
function drawnText(doc: JsonObject): string | undefined {
  const text = stringField(doc, 't');
  return numberField(doc, 'ca') === 1 ? text?.toUpperCase() : text;
}

/** Fits one text document in place; returns its size when it still overflows. */
function fitDocument(doc: JsonObject, context: DocContext): number | undefined {
  const designedPx = numberField(doc, 's');
  const text = drawnText(doc);
  const fontName = stringField(doc, 'f');
  const boxPx = boxWidth(doc, context.rule);
  if (designedPx === undefined || text === undefined || fontName === undefined) return undefined;
  if (boxPx === undefined) return undefined;
  const tracking = (numberField(doc, 'tr') ?? 0) / 1000;
  const parts = pieces(text, Array.isArray(doc.sz));
  const widthAt = (sizePx: number) =>
    Math.max(
      0,
      ...parts.map(
        (part) =>
          context.measure({ text: part, fontName, sizePx }) +
          tracking * sizePx * graphemeCount(part),
      ),
    );
  const { minSizePx } = context.rule;
  const floorPx = fitFloor(designedPx, {
    minTextPx: context.minTextPx,
    ...(minSizePx === undefined ? {} : { minSizePx }),
  });
  const plan = planFit({ designedPx, boxPx, floorPx, widthAt });
  if (plan.sizePx < designedPx) {
    doc.s = plan.sizePx;
    const lineHeight = numberField(doc, 'lh');
    if (lineHeight !== undefined) doc.lh = (lineHeight * plan.sizePx) / designedPx;
  }
  return plan.overflow ? plan.sizePx : undefined;
}

function documents(layer: JsonObject): JsonObject[] {
  const document = isObject(layer.t) && isObject(layer.t.d) ? layer.t.d : undefined;
  return objectsIn(document?.k).flatMap((keyframe) => (isObject(keyframe.s) ? [keyframe.s] : []));
}

/** Returns a fitted copy of a filled template; the input is never changed. */
export function fitSlotText(
  lottie: unknown,
  context: {
    rules: Readonly<Record<string, TextFitRule>>;
    measure: MeasureCueText;
    /** Smallest readable text on the template's design canvas (`minTextPx(h)`). */
    minTextPx: number;
  },
): FitResult {
  const copy = structuredClone(lottie);
  const sites = collectSlotSites(copy);
  if (!sites.ok) return { lottie: copy, overflows: [] };
  const overflows = new Map<string, TextOverflow>();
  for (const site of sites.value) {
    if (site.kind !== 'text') continue;
    const docContext = {
      rule: context.rules[site.name] ?? {},
      measure: context.measure,
      minTextPx: context.minTextPx,
    };
    for (const doc of documents(site.layer)) {
      const sizePx = fitDocument(doc, docContext);
      const text = stringField(doc, 't') ?? '';
      const key = `${site.name}|${text}`;
      if (sizePx !== undefined && !overflows.has(key)) {
        overflows.set(key, { layer: site.name, text, sizePx });
      }
    }
  }
  return { lottie: copy, overflows: [...overflows.values()] };
}
