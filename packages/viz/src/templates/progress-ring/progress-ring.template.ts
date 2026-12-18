import { scaleLinear } from 'd3-scale';
import type { DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { arcPathData, circlePathData } from '../../layout/shapes.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { ProgressRingSlots, type ProgressRingData } from './slots.schema.js';

interface Ring {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly stroke: number;
}

function percentText(share: number): string {
  const percent = share * 100;
  const rounded =
    percent < 10 && !Number.isInteger(percent)
      ? percent.toFixed(1)
      : Math.round(percent).toFixed(0);
  return `${rounded}%`;
}

/** Wide boxes put the label beside the ring; tall ones put it underneath. */
function isSide(box: Box): boolean {
  return box.width > box.height * 1.4;
}

/** Ring diameter when the label sits beside it. */
function sideDiameter(box: Box): number {
  return Math.min(box.height, box.width * 0.32);
}

function placeRing(box: Box, labelHeight: number): { ring: Ring; side: boolean } {
  const side = isSide(box);
  const diameter = side ? sideDiameter(box) : Math.min(box.width * 0.7, box.height - labelHeight);
  const r = (diameter * 0.9) / 2;
  const cx = side ? box.x + diameter / 2 : box.x + box.width / 2;
  const cy = side
    ? box.y + box.height / 2
    : box.y + (box.height - labelHeight - diameter * 0.1) / 2;
  return { ring: { cx, cy, r, stroke: diameter * 0.09 }, side };
}

function label(data: ProgressRingData, ctx: FrameContext): TextBlock {
  const side = isSide(ctx.box);
  return textBlock(ctx, {
    text: data.label,
    path: 'data.label',
    x: 0,
    y: 0,
    maxWidth: side ? ctx.box.width - sideDiameter(ctx.box) - ctx.minTextPx : ctx.box.width,
    preferredPx: ctx.bodyPx * 1.1,
    font: bodyFont(ctx.theme),
    maxLines: side ? 4 : 3,
  });
}

function ringItems(ring: Ring, share: number): DisplayItem[] {
  const angle = scaleLinear()
    .domain([0, 1])
    .range([0, Math.PI * 2])
    .clamp(true);
  const stroke = { widthPx: ring.stroke, cap: 'round' as const };
  const track: DisplayItem = {
    kind: 'path',
    d: circlePathData(ring.cx, ring.cy, ring.r),
    stroke: { ...stroke, color: 'neutral' },
    opacity: 0.35,
  };
  if (share <= 0) return [track];
  const d = arcPathData({
    cx: ring.cx,
    cy: ring.cy,
    r: ring.r,
    startAngle: 0,
    endAngle: angle(share),
  });
  return [track, { kind: 'path', d, stroke: { ...stroke, color: 'accent' } }];
}

function frame(data: ProgressRingData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const final = data.value / data.max;
  const share = final * ctx.motion.value;
  const text = label(data, ctx);
  const { ring, side } = placeRing(box, text.height + ctx.minTextPx * 0.6);
  const center = textBlock(ctx, {
    text: percentText(final),
    path: 'data.value',
    x: ring.cx,
    y: 0,
    maxWidth: ring.r * 1.4,
    preferredPx: ring.r * 0.6,
    font: displayFont(ctx.theme),
    align: 'center',
  });
  const numberItems = center.items.map((item) => ({
    ...item,
    text: percentText(share),
    y: ring.cy - center.sizePx / 2,
  }));
  const labelX = side ? box.x + sideDiameter(box) + ctx.minTextPx : ring.cx;
  const labelY = side
    ? ring.cy - text.height / 2
    : ring.cy + ring.r + ring.stroke + ctx.minTextPx * 0.6;
  const labelItems = text.items.map((item) => ({
    ...item,
    x: labelX,
    y: item.y + labelY,
    align: side ? ('left' as const) : ('center' as const),
  }));
  return [...ringItems(ring, share), ...numberItems, ...labelItems];
}

export const progressRingTemplate = defineTemplate({
  id: 'progress-ring',
  summary:
    'A ring filling to a share of a whole, percentage in the middle. Data: value, max?, label',
  layouts: ['full-screen', 'lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle'],
  slots: ProgressRingSlots,
  example: { value: 68, label: 'of viewers leave in 3 seconds' },
  frame,
});
