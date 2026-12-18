import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { formatLike } from '../../domain/number-format.js';
import { checkOneHighlight } from '../../domain/slots.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { boardState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import {
  accentIndex,
  checkDuplicateLabels,
  naturalHeight,
  rowsLayout,
  type RowsLayout,
} from './bars-layout.js';
import { boardFrame } from './board-frame.js';
import { labelShift, rowPicture } from './bars-picture.js';
import { ComparisonBarsSlots, type ComparisonBarsData } from './slots.schema.js';

interface RowOptions {
  readonly data: ComparisonBarsData;
  readonly ctx: FrameContext;
  readonly rows: RowsLayout;
  readonly index: number;
  readonly accent: number;
}

/** The item's label, shifted right of its picture when it has one. */
function labelItems(options: RowOptions, item: ComparisonBarsData['items'][number]): DisplayItem[] {
  const { ctx, rows, index } = options;
  const shift = labelShift(item, rows);
  return textBlock(ctx, {
    text: item.label,
    path: `data.items[${String(index)}].label`,
    x: ctx.box.x + shift,
    y: rows.band(index),
    maxWidth: ctx.box.width - shift,
    preferredPx: rows.textPx,
    font: bodyFont(ctx.theme),
  }).items;
}

function rowItems(options: RowOptions): DisplayItem[] {
  const { data, ctx, rows, index, accent } = options;
  const body = ctx.box;
  const item = data.items[index];
  if (item === undefined) return [];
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
  const picture = rowPicture({ item, rows, body, index, opacity: progress });
  return [...picture, ...labelItems(options, item), ...(width < 1 ? [] : [bar]), value];
}

/** Today's bars: no actions. */
function plainFrame(data: ComparisonBarsData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title, naturalHeight(ctx, data.items.length));
  const accent = accentIndex(data);
  const bodyCtx = { ...ctx, box: titled.body };
  const rows = rowsLayout(data, bodyCtx);
  const bars = data.items.flatMap((_, index) =>
    rowItems({ data, ctx: bodyCtx, rows, index, accent }),
  );
  return [...titled.items, ...bars];
}

function frame(data: ComparisonBarsData, ctx: FrameContext): DisplayItem[] {
  const board = boardState(data.actions, ctx);
  return board.has ? boardFrame(data, ctx, board) : plainFrame(data, ctx);
}

export const comparisonBarsTemplate = defineTemplate({
  id: 'comparison-bars',
  summary:
    'Horizontal bars comparing 2–5 items; one highlighted. Data: title?, unit?, items[{label, value, highlight?, image? (file path, icon:name or emoji:x, left of the label)}], actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): an item label, text?}]: bars grow on their words',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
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
  check: (data) => [...checkOneHighlight(data.items, 'data.items'), ...checkDuplicateLabels(data)],
  actionTargets: (data) => data.items.map((item) => item.label),
  frame,
});
