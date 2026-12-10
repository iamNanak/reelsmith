import {
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { HookCue } from './hook-cue.js';
import { breakHookLines, type HookLines } from './hook-lines.js';
import { designedBoxWidth, type BoxFit } from './lottie-box.js';
import { injectSlots } from './lottie-inject.js';
import { isObject, numberField, objectsIn, stringField, type JsonObject } from './lottie-json.js';
import { collectSlotSites, findTemplateSlots } from './lottie-layers.js';
import { graphemeCount } from './scripts.js';
import { fitFloor, type MeasureCueText } from './text-fit.js';

/**
 * Fills a hook card's Lottie once the real font is known (decision 0013, steps 4–5): breaks
 * the text into lines (hook-lines.ts) in the line layers' font, fills `slot:line-1..N` and
 * empties the unused ones, sizes `box:line-N` / `box:block` plates to the text (lottie-box.ts)
 * and hides unused plates, then applies the one shared size to every line layer. Pure.
 *
 * Plate sizing: the designer's placeholder text in each `slot:line-N` of the unfilled preset,
 * measured at its designed size, is the plate's designed text width; the real line's width at
 * the shared size is its new text width. `box:block` uses the widest of each, and loses one
 * line step of height (from its bottom edge) for each unused line.
 *
 * Fit width: a point-text line fits the safe box's width (820 px, x 130–950) less the widest
 * designed plate padding (plate width − its placeholder width), so a plate that hugs its line
 * stays inside x 130–950 too. Box text (`sz`) keeps the designer's own box width.
 */
export interface HookFillInput {
  readonly hook: HookCue;
  /** The preset's unfilled Lottie: its placeholder texts size the plates. */
  readonly template: unknown;
  /** The Lottie to fill (colours already in, fonts already chosen by planCueFonts). */
  readonly lottie: unknown;
  readonly measure: MeasureCueText;
  /** Smallest readable size on the design canvas (`minTextPx(h)`): the shrink floor. */
  readonly minTextPx: number;
}

export interface HookFill {
  readonly lottie: unknown;
  readonly lines: HookLines;
  /** HOOK_TEXT_OVERFLOW when even the floor is too wide. */
  readonly issues: readonly PlanIssue[];
}

/** The safe box's width on the design canvas (x 130–950): text and plates stay inside it. */
const HOOK_FIT_WIDTH_PX = 820;

const BLOCK_BOX = 'block';

function lineName(index: number): string {
  return `line-${String(index + 1)}`;
}

/** The first text document of every `slot:<name>` layer, by name. */
function lineDocuments(lottie: unknown): Map<string, JsonObject[]> {
  const docs = new Map<string, JsonObject[]>();
  const sites = collectSlotSites(lottie);
  for (const site of sites.ok ? sites.value : []) {
    if (site.kind !== 'text') continue;
    const document = isObject(site.layer.t) && isObject(site.layer.t.d) ? site.layer.t.d : {};
    const found = objectsIn(document.k).flatMap((key) => (isObject(key.s) ? [key.s] : []));
    docs.set(site.name, [...(docs.get(site.name) ?? []), ...found]);
  }
  return docs;
}

interface LineStyle {
  readonly fontName: string;
  readonly designedPx: number;
  readonly uppercase: boolean;
  readonly trackingEm: number;
  readonly boxPx?: number;
}

function lineStyle(doc: JsonObject | undefined): LineStyle | undefined {
  const fontName = doc === undefined ? undefined : stringField(doc, 'f');
  const designedPx = doc === undefined ? undefined : numberField(doc, 's');
  if (doc === undefined || fontName === undefined || designedPx === undefined) return undefined;
  const box: unknown = Array.isArray(doc.sz) ? doc.sz[0] : undefined;
  return {
    fontName,
    designedPx,
    uppercase: numberField(doc, 'ca') === 1,
    trackingEm: (numberField(doc, 'tr') ?? 0) / 1000,
    ...(typeof box === 'number' && box > 0 ? { boxPx: box } : {}),
  };
}

/** Width of a text drawn in `doc`'s style at `sizePx` (case and tracking as drawn). */
function drawnWidth(
  measure: MeasureCueText,
  style: LineStyle,
  { text, sizePx }: { text: string; sizePx: number },
) {
  const drawn = style.uppercase ? text.toUpperCase() : text;
  const shaped = measure({ text: drawn, fontName: style.fontName, sizePx });
  return shaped + style.trackingEm * sizePx * graphemeCount(drawn);
}

/** The widest plate padding in the template (plate width − its placeholder's); 0 without plates. */
function platePaddingPx(input: HookFillInput, designed: readonly number[]): number {
  const sites = collectSlotSites(input.template);
  const names = designed.map((_, index) => lineName(index));
  const paddings = (sites.ok ? sites.value : []).flatMap((site) => {
    if (site.kind !== 'box') return [];
    const block = site.name === BLOCK_BOX;
    const text = block ? Math.max(0, ...designed) : designed[names.indexOf(site.name)];
    return text === undefined ? [] : [designedBoxWidth(site) - text];
  });
  return Math.max(0, ...paddings);
}

/** Each line layer's placeholder width at its designed size, in the template's own font. */
function placeholderWidths(input: HookFillInput): number[] {
  const docs = lineDocuments(input.template);
  return Array.from({ length: input.hook.maxLines }, (_, index) => {
    const doc = docs.get(lineName(index))?.[0];
    const style = lineStyle(doc);
    const text = doc === undefined ? undefined : stringField(doc, 't');
    if (style === undefined || text === undefined) return 0;
    return Math.max(0, drawnWidth(input.measure, style, { text, sizePx: style.designedPx }));
  });
}

function plateFits(
  input: HookFillInput,
  lines: HookLines,
  designed: readonly number[],
): Record<string, BoxFit> {
  const slots = findTemplateSlots(input.template);
  const boxes = new Set(slots.ok ? slots.value.boxes : []);
  const fits: Record<string, BoxFit> = {};
  designed.forEach((designedTextWidthPx, index) => {
    const name = lineName(index);
    if (!boxes.has(name)) return;
    const textWidthPx = lines.widthsPx[index];
    fits[name] = textWidthPx === undefined ? 'hidden' : { textWidthPx, designedTextWidthPx };
  });
  if (boxes.has(BLOCK_BOX)) {
    const textWidthPx = Math.max(0, ...lines.widthsPx);
    const unused = Math.max(0, input.hook.maxLines - lines.lines.length);
    fits[BLOCK_BOX] = {
      textWidthPx,
      designedTextWidthPx: Math.max(0, ...designed),
      trimHeightPx: unused * input.hook.lineStepPx,
    };
  }
  return fits;
}

/** Sets every line layer's size (and line height, by the same factor) to the shared size. */
function applySize(lottie: unknown, maxLines: number, sizePx: number): void {
  const docs = lineDocuments(lottie);
  for (let index = 0; index < maxLines; index += 1) {
    for (const doc of docs.get(lineName(index)) ?? []) {
      const designedPx = numberField(doc, 's');
      if (designedPx === undefined || sizePx >= designedPx) continue;
      doc.s = sizePx;
      const lineHeight = numberField(doc, 'lh');
      if (lineHeight !== undefined) doc.lh = (lineHeight * sizePx) / designedPx;
    }
  }
}

function breakLines(
  input: HookFillInput,
  designed: readonly number[],
): Result<HookLines, EngineError> {
  const style = lineStyle(lineDocuments(input.lottie).get(lineName(0))?.[0]);
  if (style === undefined) {
    const message = "The hook preset's slot:line-1 has no font or text size.";
    return err(engineError('TEMPLATE_INVALID', message, 'Export slot:line-1 as a text layer.'));
  }
  const lines = breakHookLines({
    text: input.hook.text,
    maxLines: input.hook.maxLines,
    fitWidthPx: style.boxPx ?? HOOK_FIT_WIDTH_PX - platePaddingPx(input, designed),
    designedPx: style.designedPx,
    floorPx: fitFloor(style.designedPx, { minTextPx: input.minTextPx }),
    uppercase: style.uppercase,
    fontName: style.fontName,
    trackingEm: style.trackingEm,
    measure: input.measure,
  });
  if (lines.ok) return lines;
  return err(engineError(lines.error.code, lines.error.message, lines.error.hint));
}

export function fillHook(input: HookFillInput): Result<HookFill, EngineError> {
  const designed = placeholderWidths(input);
  const lines = breakLines(input, designed);
  if (!lines.ok) return lines;
  const texts: Record<string, string> = {};
  for (let index = 0; index < input.hook.maxLines; index += 1) {
    texts[lineName(index)] = lines.value.lines[index] ?? '';
  }
  const boxes = plateFits(input, lines.value, designed);
  const filled = injectSlots(input.lottie, { texts, colors: {}, boxes });
  if (!filled.ok) return filled;
  applySize(filled.value, input.hook.maxLines, lines.value.sizePx);
  return ok({ lottie: filled.value, lines: lines.value, issues: lines.value.issues });
}
