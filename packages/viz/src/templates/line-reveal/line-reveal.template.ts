import { scaleLinear } from 'd3-scale';
import { curveMonotoneX, line } from 'd3-shape';
import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { formatForSpeech, roundForSpeech } from '../../domain/number-format.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { dot } from '../../layout/shapes.js';
import { withTitle } from '../../layout/title.js';
import { LineRevealSlots, type LineRevealData } from './slots.schema.js';

type Point = LineRevealData['points'][number];

/** Years read as years ("2019"), everything else rounded for speech. */
function xLabel(x: number): string {
  return Number.isInteger(x) && x >= 1900 && x <= 2100 ? String(x) : roundForSpeech(x);
}

function chartBox(body: Box, ctx: FrameContext): Box {
  const top = lineHeight(Math.round(ctx.bodyPx * 1.2)) + ctx.minTextPx * 0.4;
  const bottom = lineHeight(ctx.bodyPx) + ctx.minTextPx * 0.4;
  const height = Math.min(body.height - top - bottom, body.width * 0.9);
  return { x: body.x, y: body.y + top, width: body.width, height: Math.max(0, height) };
}

function scales(points: readonly Point[], chart: Box, pad: number) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = scaleLinear()
    .domain([Math.min(...xs), Math.max(...xs)])
    .range([chart.x + pad, chart.x + chart.width - pad]);
  const y = scaleLinear()
    .domain([Math.min(0, ...ys), Math.max(...ys)])
    .nice()
    .range([chart.y + chart.height, chart.y + pad]);
  return { x, y };
}

function axisItems(data: LineRevealData, ctx: FrameContext, chart: Box): DisplayItem[] {
  const first = data.points[0]?.x ?? 0;
  const last = data.points.at(-1)?.x ?? 0;
  const font = { ...bodyFont(ctx.theme), sizePx: ctx.bodyPx };
  const y = chart.y + chart.height + ctx.minTextPx * 0.4;
  const base = { kind: 'text', y, font, color: 'text', opacity: 0.8 } as const;
  return [
    {
      kind: 'rect',
      x: chart.x,
      y: chart.y + chart.height,
      width: chart.width,
      height: 3,
      fill: 'neutral',
      opacity: 0.6,
    },
    { ...base, text: xLabel(first), x: chart.x, align: 'left' },
    { ...base, text: xLabel(last), x: chart.x + chart.width, align: 'right' },
  ];
}

function endItems(
  data: LineRevealData,
  ctx: FrameContext,
  end: { x: number; y: number; r: number },
): DisplayItem[] {
  const shown = easedProgress(ctx.motion.localMs, ctx.motion.settleMs - 200, ctx.motion.settleMs);
  if (shown <= 0) return [];
  const sizePx = Math.round(ctx.bodyPx * 1.2);
  const lastY = data.points.at(-1)?.y ?? 0;
  return [
    { ...dot({ cx: end.x, cy: end.y, r: end.r, fill: 'accent' }), opacity: shown },
    {
      kind: 'text',
      text: formatForSpeech(lastY, data.unit),
      x: end.x + end.r,
      y: end.y - end.r - sizePx * 1.15,
      font: { ...displayFont(ctx.theme), sizePx },
      align: 'right',
      color: 'accent',
      opacity: shown,
    },
  ];
}

function frame(data: LineRevealData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title);
  const strokePx = Math.max(4, ctx.minTextPx * 0.14);
  const chart = chartBox(titled.body, ctx);
  const { x, y } = scales(data.points, chart, strokePx * 1.6);
  const d =
    line<Point>(
      (p) => x(p.x),
      (p) => y(p.y),
    ).curve(curveMonotoneX)(data.points) ?? '';
  const last = data.points.at(-1) ?? { x: 0, y: 0 };
  const path: DisplayItem = {
    kind: 'path',
    d,
    stroke: { color: 'accent', widthPx: strokePx, cap: 'round' },
    trim: { start: 0, end: ctx.motion.value },
  };
  const end = { x: x(last.x), y: y(last.y), r: strokePx * 1.6 };
  return [...titled.items, ...axisItems(data, ctx, chart), path, ...endItems(data, ctx, end)];
}

export const lineRevealTemplate = defineTemplate({
  id: 'line-reveal',
  summary:
    'A trend drawn left to right, end value highlighted. Data: title?, unit?, points[{x, y}]',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: LineRevealSlots,
  example: {
    title: 'Subscribers',
    points: [
      { x: 2019, y: 1200 },
      { x: 2021, y: 9100 },
      { x: 2023, y: 41_000 },
      { x: 2024, y: 96_000 },
    ],
  },
  frame,
});
