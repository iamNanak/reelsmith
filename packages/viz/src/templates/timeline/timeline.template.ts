import { scalePoint } from 'd3-scale';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { checkOneHighlight, highlightIndex } from '../../domain/slots.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { dot, linePathData } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { TimelineSlots, type TimelineData } from './slots.schema.js';

interface Milestone {
  readonly ctx: FrameContext;
  readonly item: TimelineData['items'][number];
  readonly index: number;
  readonly accent: boolean;
  /** Where the dot sits. */
  readonly x: number;
  readonly y: number;
  /** Room for the text. */
  readonly textBox: Box;
  readonly align: 'left' | 'center';
}

function milestoneItems(m: Milestone): DisplayItem[] {
  const { ctx, textBox } = m;
  const textX = m.align === 'center' ? textBox.x + textBox.width / 2 : textBox.x;
  const date = textBlock(ctx, {
    text: m.item.date,
    path: `data.items[${String(m.index)}].date`,
    ...{ x: textX, y: textBox.y, maxWidth: textBox.width, align: m.align },
    preferredPx: ctx.bodyPx * 1.1,
    font: displayFont(ctx.theme),
    color: m.accent ? 'accent' : 'text',
  });
  const label = textBlock(ctx, {
    text: m.item.label,
    path: `data.items[${String(m.index)}].label`,
    ...{ x: textX, y: textBox.y + date.height, maxWidth: textBox.width, align: m.align },
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
  });
  const marker = dot({
    cx: m.x,
    cy: m.y,
    r: ctx.minTextPx * 0.3,
    fill: m.accent ? 'accent' : 'neutral',
  });
  return [marker, ...date.items, ...label.items];
}

/** Stacked down the frame when it is tall or each column would hold under 6 em of text. */
function isVertical(ctx: FrameContext, count: number): boolean {
  return ctx.box.height > ctx.box.width || ctx.box.width / count < ctx.bodyPx * 6;
}

/** Room one milestone's text needs: the date and up to two label lines. */
function rowHeight(ctx: FrameContext): number {
  return lineHeight(ctx.bodyPx) * 3 + ctx.minTextPx * 0.5;
}

function contentHeight(ctx: FrameContext, count: number): number {
  return isVertical(ctx, count) ? rowHeight(ctx) * count : ctx.minTextPx * 1.3 + rowHeight(ctx);
}

function checkDensity(ctx: FrameContext, body: Box, count: number): void {
  if (!isVertical(ctx, count) || body.height / count >= lineHeight(ctx.bodyPx) * 2.2) return;
  ctx.report({
    severity: 'error',
    code: 'TOO_DENSE',
    path: 'data.items',
    message: `${String(count)} milestones do not fit in the ${ctx.layout} area of this frame`,
    hint: 'Use fewer milestones, drop the title, or use layout "full-screen".',
  });
}

/** Milestones are stacked down the frame when it is tall, spread across when it is wide. */
function placements(data: TimelineData, ctx: FrameContext, body: Box) {
  const count = data.items.length;
  const vertical = isVertical(ctx, count);
  const row = rowHeight(ctx);
  const indexes = data.items.map((_, i) => i);
  if (vertical) {
    const y = scalePoint<number>()
      .domain(indexes)
      .range([body.y, body.y + body.height])
      .padding(0.5);
    const axisX = body.x + ctx.minTextPx * 0.3;
    const textX = axisX + ctx.minTextPx * 0.9;
    const box = (i: number): Box => ({
      x: textX,
      y: (y(i) ?? 0) - ctx.minTextPx * 0.6,
      width: body.x + body.width - textX,
      height: row,
    });
    return { vertical, at: (i: number) => ({ x: axisX, y: y(i) ?? 0, textBox: box(i) }) };
  }
  const x = scalePoint<number>()
    .domain(indexes)
    .range([body.x, body.x + body.width])
    .padding(0.5);
  const axisY = body.y + ctx.minTextPx * 0.5;
  const width = (body.width / count) * 0.94;
  const box = (i: number): Box => ({
    x: (x(i) ?? 0) - width / 2,
    y: axisY + ctx.minTextPx * 0.8,
    width,
    height: row,
  });
  return { vertical, at: (i: number) => ({ x: x(i) ?? 0, y: axisY, textBox: box(i) }) };
}

function frame(data: TimelineData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title, contentHeight(ctx, data.items.length));
  checkDensity(ctx, titled.body, data.items.length);
  const place = placements(data, ctx, titled.body);
  const accent = highlightIndex(data.items, data.items.length - 1);
  const first = place.at(0);
  const last = place.at(data.items.length - 1);
  const axis: DisplayItem = {
    kind: 'path',
    d: linePathData(first, last),
    stroke: { color: 'neutral', widthPx: Math.max(3, ctx.minTextPx * 0.08), cap: 'round' },
    trim: { start: 0, end: ctx.motion.value },
  };
  const milestones = data.items.flatMap((item, index) => {
    const reached = index / Math.max(1, data.items.length - 1);
    const shown = Math.min(1, Math.max(0, (ctx.motion.value - reached * 0.9) / 0.1));
    if (shown <= 0) return [];
    const at = place.at(index);
    const align = place.vertical ? ('left' as const) : ('center' as const);
    const items = milestoneItems({ ctx, item, index, accent: index === accent, ...at, align });
    return items.map((part) => fadeItem(part, shown));
  });
  return [...titled.items, axis, ...milestones];
}

export const timelineTemplate = defineTemplate({
  id: 'timeline',
  summary:
    'Dated milestones along an axis; one highlighted. Data: title?, items[{date, label, highlight?}]',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: TimelineSlots,
  example: {
    items: [
      { date: '2019', label: 'First video' },
      { date: '2021', label: '100K followers' },
      { date: '2026', label: 'Launched the app', highlight: true },
    ],
  },
  check: (data) => checkOneHighlight(data.items, 'data.items'),
  frame,
});
