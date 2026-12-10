import { scaleBand, scaleLinear } from 'd3-scale';
import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { formatForSpeech, formatLike } from '../../domain/number-format.js';
import type { Box } from '../../domain/safe-area.js';
import { checkOneHighlight, highlightIndex } from '../../domain/slots.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { ComparisonBarsSlots, type ComparisonBarsData } from './slots.schema.js';

interface RowsLayout {
  readonly band: (index: number) => number;
  readonly thickness: number;
  readonly barX: (value: number) => number;
  readonly textPx: number;
}

function rowsLayout(data: ComparisonBarsData, ctx: FrameContext, body: Box): RowsLayout {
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
  const valueWidths = data.items.map((item) =>
    estimateTextWidth(formatForSpeech(item.value, data.unit), textPx),
  );
  const reserve = Math.max(...valueWidths) + textPx * 0.4;
  const max = Math.max(...data.items.map((item) => item.value), 1e-9);
  const x = scaleLinear()
    .domain([0, max])
    .range([0, Math.max(0, body.width - reserve)]);
  return { band: (i) => band(i) ?? body.y, thickness: Math.max(thickness, 4), barX: x, textPx };
}

interface RowOptions {
  readonly data: ComparisonBarsData;
  readonly ctx: FrameContext;
  readonly rows: RowsLayout;
  readonly index: number;
  readonly accent: number;
}

function rowItems(options: RowOptions): DisplayItem[] {
  const { data, ctx, rows, index, accent } = options;
  const body = ctx.box;
  const item = data.items[index];
  if (item === undefined) return [];
  const label = textBlock(ctx, {
    text: item.label,
    path: `data.items[${String(index)}].label`,
    x: body.x,
    y: rows.band(index),
    maxWidth: body.width,
    preferredPx: rows.textPx,
    font: bodyFont(ctx.theme),
  });
  // Each bar starts a shared stagger after the one above it; all land on the stressed word.
  const delay = staggerOffset(ctx.motion.timing, index, data.items.length);
  const progress = easedProgress(ctx.motion.localMs, delay, ctx.motion.settleMs);
  const barY = rows.band(index) + lineHeight(rows.textPx);
  const width = rows.barX(item.value * progress);
  const fill = index === accent ? 'accent' : 'neutral';
  const radius = rows.thickness * 0.2;
  const bar: DisplayItem = {
    kind: 'rect',
    x: body.x,
    y: barY,
    width,
    height: rows.thickness,
    fill,
    radius,
  };
  const value: DisplayItem = {
    kind: 'text',
    text: formatLike(item.value * progress, item.value, data.unit),
    x: body.x + width + rows.textPx * 0.3,
    y: barY + (rows.thickness - rows.textPx) / 2,
    font: { ...displayFont(ctx.theme), sizePx: rows.textPx },
    align: 'left',
    color: index === accent ? 'accent' : 'text',
  };
  return [...label.items, ...(width < 1 ? [] : [bar]), value];
}

/** Rows never grow past their natural height, so 2 bars do not spread over the whole frame. */
function naturalHeight(ctx: FrameContext, count: number): number {
  return ((lineHeight(ctx.bodyPx) + ctx.bodyPx * 1.1) / 0.75) * count;
}

function frame(data: ComparisonBarsData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title, naturalHeight(ctx, data.items.length));
  const values = data.items.map((item) => item.value);
  const accent = highlightIndex(data.items, values.indexOf(Math.max(...values)));
  const bodyCtx = { ...ctx, box: titled.body };
  const rows = rowsLayout(data, bodyCtx, titled.body);
  const bars = data.items.flatMap((_, index) =>
    rowItems({ data, ctx: bodyCtx, rows, index, accent }),
  );
  return [...titled.items, ...bars];
}

export const comparisonBarsTemplate = defineTemplate({
  id: 'comparison-bars',
  summary:
    'Horizontal bars comparing 2–5 items; one highlighted. Data: title?, unit?, items[{label, value, highlight?}]',
  layouts: ['full-screen', 'behind-speaker', 'split'],
  slots: ComparisonBarsSlots,
  example: {
    title: 'Monthly cost',
    unit: 'USD',
    items: [
      { label: 'Agency', value: 2000 },
      { label: 'Freelancer', value: 600 },
      { label: 'Our tool', value: 29, highlight: true },
    ],
  },
  check: (data) => checkOneHighlight(data.items, 'data.items'),
  frame,
});
