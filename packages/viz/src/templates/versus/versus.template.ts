import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { largestFit } from '../../layout/fit-size.js';
import { reportTooDense, revealProgress } from '../../layout/reveal.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { VersusSlots, type VersusData } from './slots.schema.js';
import { sideItems, sideLayout, type SideLayout, type SideName } from './versus-sides.js';

/** Side by side on wide and square frames, stacked top and bottom on tall ones. */
function sideBySide(ctx: FrameContext): boolean {
  return ctx.size.width >= ctx.size.height;
}

/** The room between the two cards, where "vs" sits. */
function gapSize(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * (sideBySide(ctx) ? 1.8 : 1));
}

interface Measured {
  readonly sides: readonly [SideLayout, SideLayout];
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly height: number;
}

function measure(data: VersusData, ctx: FrameContext, px: number): Measured {
  const across = sideBySide(ctx);
  const cardWidth = across ? (ctx.box.width - gapSize(ctx)) / 2 : ctx.box.width;
  const side = (name: SideName) =>
    sideLayout(ctx, { side: data[name], name, width: cardWidth, px });
  const sides = [side('left'), side('right')] as const;
  const cardHeight = Math.max(sides[0].height, sides[1].height);
  const height = across ? cardHeight : 2 * cardHeight + gapSize(ctx);
  return { sides, cardWidth, cardHeight, height };
}

/** Points as large as the box allows, from a little over the label size down to the minimum. */
function fitted(data: VersusData, ctx: FrameContext): Measured {
  const room = withTitle(ctx, data.title).body.height;
  return largestFit({
    fromPx: ctx.bodyPx * 1.3,
    minPx: ctx.minTextPx,
    build: (px) => measure(data, ctx, px),
    fits: (m) => m.height <= room,
  });
}

function cards(m: Measured, body: Box, ctx: FrameContext): [Box, Box] {
  const size = { width: m.cardWidth, height: m.cardHeight };
  const shift = m.cardWidth + gapSize(ctx);
  if (sideBySide(ctx)) {
    return [
      { x: body.x, y: body.y, ...size },
      { x: body.x + shift, y: body.y, ...size },
    ];
  }
  return [
    { x: body.x, y: body.y, ...size },
    { x: body.x, y: body.y + m.cardHeight + gapSize(ctx), ...size },
  ];
}

function vsItems(ctx: FrameContext, [a, b]: [Box, Box]): DisplayItem[] {
  const across = sideBySide(ctx);
  const cx = across ? (a.x + a.width + b.x) / 2 : a.x + a.width / 2;
  const cy = across ? a.y + a.height / 2 : (a.y + a.height + b.y) / 2;
  const vs = textBlock(ctx, {
    text: 'vs',
    path: 'data',
    ...{ x: cx, y: 0, maxWidth: gapSize(ctx) * 2 },
    preferredPx: ctx.minTextPx,
    font: bodyFont(ctx.theme),
    align: 'center',
    color: 'neutral',
  });
  return vs.items.map((item) => ({ ...item, y: cy - item.font.sizePx / 2 }));
}

function frame(data: VersusData, ctx: FrameContext): DisplayItem[] {
  const m = fitted(data, ctx);
  const titled = withTitle(ctx, data.title, m.height);
  if (m.height > titled.body.height) reportTooDense(ctx, 'data', 'The two sides');
  const boxes = cards(m, titled.body, ctx);
  const accent: SideName = data.highlight ?? 'right';
  const left = sideItems(ctx, { layout: m.sides[0], card: boxes[0], accent: accent === 'left' });
  const right = sideItems(ctx, { layout: m.sides[1], card: boxes[1], accent: accent === 'right' });
  const first = revealProgress(ctx, 0, 2);
  const second = revealProgress(ctx, 1, 2);
  const later =
    second <= 0 ? [] : [...vsItems(ctx, boxes), ...right].map((i) => fadeItem(i, second));
  return [...titled.items, ...left.map((i) => fadeItem(i, first)), ...later];
}

export const versusTemplate = defineTemplate({
  id: 'versus',
  summary:
    'Two named sides compared, each with up to 3 short points and "vs" between; the left shows first, then the right; the highlighted side (default right) is in the accent colour. Stacked on tall frames, side by side on wide ones. Data: title?, left{label, points?[≤3]}, right{label, points?[≤3]}, highlight? ("left" | "right")',
  layouts: ['full-screen', 'split'],
  slots: VersusSlots,
  example: {
    left: { label: 'Agency', points: ['$2,000 a month', 'Two weeks'] },
    right: { label: 'Reelsmith', points: ['Free', 'Two minutes'] },
  },
  frame,
});
