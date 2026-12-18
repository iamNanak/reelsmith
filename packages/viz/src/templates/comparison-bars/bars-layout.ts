import { textBlock } from '../../layout/text-items.js';
import { bodyFont } from '../../domain/theme.js';
import { scaleBand, scaleLinear } from 'd3-scale';
import { formatForSpeech } from '../../domain/number-format.js';
import type { DisplayItem } from '../../domain/display-list.js';
import { highlightIndex } from '../../domain/slots.js';
import type { FrameContext, VizIssue } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { pictureColumn, pictureSide } from './bars-picture.js';
import type { ComparisonBarsData } from './slots.schema.js';

export interface RowsLayout {
  readonly band: (index: number) => number;
  /** Side of each item's picture; 0 when none is drawn. */
  readonly pictureSide: number;
  /** Width the picture column takes at the left; labels and bars start after it. */
  readonly column: number;
  readonly thickness: number;
  readonly barX: (value: number) => number;
  /** Width of a bar at the data's largest value: an empty track's length. */
  readonly trackWidth: number;
  readonly textPx: number;
}

/**
 * Bands, bar thickness and the bar scale, in `ctx.box`. `extraTexts` are other texts a value can show ("?",
 * a revealed text): the value column is reserved for the widest, so nothing moves when one lands.
 */
export function rowsLayout(
  data: ComparisonBarsData,
  ctx: FrameContext,
  extraTexts: readonly string[] = [],
): RowsLayout {
  const body = ctx.box;
  const textPx = ctx.bodyPx;
  const labelHeight = lineHeight(textPx);
  const band = scaleBand<number>()
    .domain(data.items.map((_, i) => i))
    .range([body.y, body.y + body.height])
    .paddingInner(0.25);
  const thickness = Math.min(band.bandwidth() - labelHeight, textPx * 1.1);
  if (thickness < textPx * 0.3) {
    ctx.report({
      severity: 'error',
      code: 'TOO_DENSE',
      path: 'data.items',
      message: `${String(data.items.length)} bars do not fit in the ${ctx.layout} area of this frame`,
      hint: 'Use fewer items, drop the title, or use layout "full-screen".',
    });
  }
  const thick = Math.max(thickness, 4);
  const side = pictureSide(data, ctx, { textPx, thickness: thick, pitch: band.step() });
  const column = pictureColumn(side, textPx);
  const reserve = valueReserve(data, textPx, extraTexts);
  const max = Math.max(...data.items.map((item) => item.value), 1e-9);
  const x = scaleLinear()
    .domain([0, max])
    .range([0, Math.max(0, body.width - column - reserve)]);
  return {
    band: (i) => band(i) ?? body.y,
    pictureSide: side,
    column,
    thickness: thick,
    barX: x,
    trackWidth: x(max),
    textPx,
  };
}

/** Width kept for the value column: the widest text a value can show. */
function valueReserve(data: ComparisonBarsData, textPx: number, extraTexts: readonly string[]) {
  const widths = [
    ...data.items.map((item) => formatForSpeech(item.value, data.unit)),
    ...extraTexts,
  ];
  return Math.max(...widths.map((text) => estimateTextWidth(text, textPx))) + textPx * 0.4;
}

/** An item's label, after the picture column. */
export function labelItems(ctx: FrameContext, rows: RowsLayout, row: Row): DisplayItem[] {
  const x = ctx.box.x + rows.column;
  const path = `data.items[${String(row.index)}].label`;
  const font = bodyFont(ctx.theme);
  const maxWidth = ctx.box.width - rows.column;
  const block = { text: row.text, path, x, y: rows.band(row.index), maxWidth, font };
  return textBlock(ctx, { ...block, preferredPx: rows.textPx }).items;
}

interface Row {
  readonly index: number;
  readonly text: string;
}

/** Rows never grow past their natural height, so 2 bars do not spread over the whole frame. */
export function naturalHeight(ctx: FrameContext, count: number): number {
  return ((lineHeight(ctx.bodyPx) + ctx.bodyPx * 1.1) / 0.75) * count;
}

/** The accent item: the one marked `highlight`, else the largest. */
export function accentIndex(data: ComparisonBarsData): number {
  const values = data.items.map((item) => item.value);
  return highlightIndex(data.items, values.indexOf(Math.max(...values)));
}

/** Labels are the action targets: with actions, two bars with one label make a target ambiguous. */
export function checkDuplicateLabels(data: ComparisonBarsData): VizIssue[] {
  if ((data.actions?.length ?? 0) === 0) return [];
  const seen = new Set<string>();
  return data.items.flatMap((item, index) => {
    if (!seen.has(item.label)) {
      seen.add(item.label);
      return [];
    }
    return [
      {
        severity: 'error' as const,
        code: 'DUPLICATE_LABEL',
        path: `data.items[${String(index)}].label`,
        message: `"${item.label}" is used by more than one bar, so an action cannot tell them apart`,
        hint: 'Give each bar a different label.',
      },
    ];
  });
}
