import { interpolateNumber } from 'd3-interpolate';
import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { formatForSpeech, formatLike } from '../../domain/number-format.js';
import { insetBox, type Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { BeforeAfterSlots, type BeforeAfterData, type BeforeAfterSide } from './slots.schema.js';

interface Panel {
  readonly ctx: FrameContext;
  readonly side: BeforeAfterSide;
  readonly name: 'before' | 'after';
  readonly box: Box;
  readonly unit: string | undefined;
  /** 0..1: how far the number has counted. */
  readonly progress: number;
}

/** Two halves: side by side when each half still holds about 9 em of text, else stacked. */
function halves(body: Box, gap: number, minTextPx: number): [Box, Box] {
  if ((body.width - gap) / 2 >= minTextPx * 9) {
    const width = (body.width - gap) / 2;
    return [
      { ...body, width },
      { ...body, x: body.x + width + gap, width },
    ];
  }
  const height = (body.height - gap) / 2;
  return [
    { ...body, height },
    { ...body, y: body.y + height + gap, height },
  ];
}

function panelItems(p: Panel): DisplayItem[] {
  const { ctx } = p;
  const inner = insetBox(p.box, Math.round(ctx.minTextPx * 0.5));
  const accent = p.name === 'after';
  // A short, wide card puts its label on the left and its number on the right.
  const row = inner.width >= inner.height * 2.5;
  const labelWidth = row ? inner.width * 0.4 : inner.width;
  const label = textBlock(ctx, {
    text: p.side.label,
    path: `data.${p.name}.label`,
    ...{ x: inner.x, y: inner.y, maxWidth: labelWidth },
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 2,
  });
  const card: DisplayItem = {
    kind: 'rect',
    ...p.box,
    fill: accent ? 'accent' : 'neutral',
    radius: ctx.minTextPx * 0.4,
    opacity: 0.2,
  };
  if (row) {
    const labelY = inner.y + (inner.height - label.height) / 2;
    const right = { ...inner, x: inner.x + labelWidth, width: inner.width - labelWidth };
    const labels = label.items.map((item) => ({ ...item, y: item.y - inner.y + labelY }));
    return [card, ...labels, ...valueItems(p, right, accent)];
  }
  const below = { ...inner, y: inner.y + label.height, height: inner.height - label.height };
  return [card, ...label.items, ...valueItems(p, below, accent)];
}

function valueItems(p: Panel, area: Box, accent: boolean): DisplayItem[] {
  const { ctx, side } = p;
  if (side.image !== undefined) {
    return [{ kind: 'image', ref: side.image, ...insetBox(area, Math.round(ctx.minTextPx * 0.2)) }];
  }
  const value = side.value ?? 0;
  const number = textBlock(ctx, {
    text: formatForSpeech(value, p.unit),
    path: `data.${p.name}.value`,
    ...{ x: area.x, y: area.y, maxWidth: area.width },
    preferredPx: Math.min(area.height * 0.8, ctx.size.height * 0.12),
    font: displayFont(ctx.theme),
    color: accent ? 'accent' : 'text',
  });
  const shown = formatLike(interpolateNumber(0, value)(p.progress), value, p.unit);
  const y = area.y + Math.max(0, (area.height - number.sizePx) / 2);
  return number.items.map((item) => ({ ...item, text: p.progress >= 1 ? item.text : shown, y }));
}

/** The after card wipes in from the before card's edge, then its number counts up. */
function frame(data: BeforeAfterData, ctx: FrameContext): DisplayItem[] {
  const titled = withTitle(ctx, data.title);
  const [first, second] = halves(titled.body, Math.round(ctx.minTextPx * 0.5), ctx.minTextPx);
  const { localMs, settleMs } = ctx.motion;
  const wipe = easedProgress(localMs, settleMs * 0.35, settleMs * 0.75);
  const before = panelItems({
    ctx,
    side: data.before,
    name: 'before',
    box: first,
    unit: data.unit,
    progress: 1,
  });
  const afterAll = panelItems({
    ctx,
    side: data.after,
    name: 'after',
    box: second,
    unit: data.unit,
    progress: easedProgress(localMs, settleMs * 0.6, settleMs),
  });
  const sideways = second.x > first.x;
  const wiped: Box = sideways
    ? { ...second, width: second.width * wipe }
    : { ...second, height: second.height * wipe };
  const bar: DisplayItem[] =
    wipe > 0 && wipe < 1
      ? [{ kind: 'rect', ...edge(wiped, sideways, ctx.minTextPx * 0.12), fill: 'accent' }]
      : [];
  const after = afterAll.map((item, index) =>
    index === 0
      ? { ...item, ...wiped }
      : fadeItem(item, easedProgress(localMs, settleMs * 0.6, settleMs * 0.8)),
  );
  return [...titled.items, ...before, ...(wipe > 0 ? after : []), ...bar];
}

/** The thin bar at the moving edge of the wipe. */
function edge(wiped: Box, sideways: boolean, thickness: number): Box {
  return sideways
    ? {
        x: wiped.x + wiped.width - thickness / 2,
        y: wiped.y,
        width: thickness,
        height: wiped.height,
      }
    : {
        x: wiped.x,
        y: wiped.y + wiped.height - thickness / 2,
        width: wiped.width,
        height: thickness,
      };
}

export const beforeAfterTemplate = defineTemplate({
  id: 'before-after',
  summary:
    'Two states with a wipe from before to after. Data: title?, unit?, before{label, value|image}, after{label, value|image}',
  layouts: ['full-screen', 'lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle'],
  slots: BeforeAfterSlots,
  example: {
    unit: 'hours',
    before: { label: 'By hand', value: 6 },
    after: { label: 'With AI', value: 0.5 },
  },
  frame,
});
