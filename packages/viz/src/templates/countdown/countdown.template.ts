import type { DisplayItem } from '../../domain/display-list.js';
import { applyEntrance } from '../../domain/entrances.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { circlePathData } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { countdownTiming } from './countdown-timing.js';
import { CountdownSlots, type CountdownData } from './slots.schema.js';

interface Ring {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly stroke: number;
}

interface Count {
  /** The number on screen; 0 means the end word. */
  readonly n: number;
  /** Ms since this number appeared. */
  readonly sinceMs: number;
  /** Share of the count still to run, 0..1. */
  readonly left: number;
  readonly tickMs: number;
}

function countAt(data: CountdownData, ctx: FrameContext): Count {
  const { startMs, tickMs } = countdownTiming(ctx.motion, data.from);
  const run = ctx.motion.localMs - startMs;
  if (run < 0) return { n: data.from, sinceMs: ctx.motion.localMs, left: 1, tickMs };
  const ticks = Math.floor(run / tickMs);
  const n = Math.min(data.from, Math.max(0, data.from - ticks));
  const sinceMs = run - Math.min(ticks, data.from) * tickMs;
  return { n, sinceMs, left: Math.min(1, Math.max(0, 1 - run / (data.from * tickMs))), tickMs };
}

function placeRing(box: Box, top: number): Ring {
  const diameter = Math.min(box.width * 0.7, box.height - top);
  return {
    cx: box.x + box.width / 2,
    cy: box.y + top + diameter / 2,
    r: (diameter * 0.9) / 2,
    stroke: diameter * 0.09,
  };
}

function ringItems(ring: Ring, left: number): DisplayItem[] {
  const stroke = { widthPx: ring.stroke, cap: 'round' as const };
  const d = circlePathData(ring.cx, ring.cy, ring.r);
  const track: DisplayItem = {
    kind: 'path',
    d,
    stroke: { ...stroke, color: 'neutral' },
    opacity: 0.35,
  };
  if (left <= 0) return [track];
  const arc: DisplayItem = {
    kind: 'path',
    d,
    stroke: { ...stroke, color: 'text' },
    trim: { start: 0, end: left },
  };
  return [track, arc];
}

interface CenterOptions {
  readonly data: CountdownData;
  readonly ctx: FrameContext;
  readonly ring: Ring;
  readonly count: Count;
}

function centerItems(options: CenterOptions) {
  const { data, ctx, ring, count } = options;
  const widest = String(data.from).length >= data.end.length ? String(data.from) : data.end;
  const sizing = textBlock(ctx, {
    text: widest,
    path: 'data.end',
    x: ring.cx,
    y: 0,
    maxWidth: ring.r * 1.5,
    preferredPx: ring.r * 0.9,
    font: displayFont(ctx.theme),
    align: 'center',
  });
  const isEnd = count.n === 0;
  const items = sizing.items.map((item): DisplayItem => ({
    ...item,
    text: isEnd ? data.end : String(count.n),
    y: ring.cy - sizing.sizePx / 2,
    color: isEnd ? 'accent' : 'text',
  }));
  return applyEntrance({
    items,
    name: 'pop',
    localMs: count.sinceMs,
    durationMs: count.tickMs,
    box: ctx.box,
  });
}

function frame(data: CountdownData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const heading =
    data.label === undefined
      ? undefined
      : textBlock(ctx, {
          text: data.label,
          path: 'data.label',
          x: box.x + box.width / 2,
          y: box.y,
          maxWidth: box.width,
          preferredPx: ctx.bodyPx * 1.1,
          font: bodyFont(ctx.theme),
          maxLines: 2,
          align: 'center',
        });
  const top = heading === undefined ? 0 : heading.height + ctx.minTextPx * 0.6;
  const ring = placeRing(box, top);
  const count = countAt(data, ctx);
  return [
    ...(heading?.items ?? []),
    ...ringItems(ring, count.left),
    ...centerItems({ data, ctx, ring, count }),
  ];
}

export const countdownTemplate = defineTemplate({
  id: 'countdown',
  summary:
    'A ring that empties as the seconds count down, then an end word. Data: from (1–60 s), label?, end? (default GO)',
  layouts: ['full-screen', 'lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle'],
  slots: CountdownSlots,
  example: { from: 5, label: 'Launch in' },
  frame,
});
