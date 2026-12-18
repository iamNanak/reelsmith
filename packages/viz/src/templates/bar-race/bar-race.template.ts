import { scaleLinear } from 'd3-scale';
import type { DisplayItem } from '../../domain/display-list.js';
import { formatForSpeech } from '../../domain/number-format.js';
import type { Box } from '../../domain/safe-area.js';
import { checkOneHighlight, highlightIndex } from '../../domain/slots.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { raceState } from './race-state.js';
import { BarRaceSlots, type BarRaceData } from './slots.schema.js';

/** The last frame is held for this long before the wrapper's fade-out starts. */
const HOLD_BEFORE_EXIT_MS = 600;

interface Rows {
  readonly rowHeight: number;
  readonly thickness: number;
  readonly barMax: number;
  readonly textPx: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rowsOf(data: BarRaceData, ctx: FrameContext, body: Box): Rows {
  const textPx = ctx.bodyPx;
  const count = data.items.length;
  const rowHeight = body.height / count;
  const thickness = Math.min(rowHeight - lineHeight(textPx) - textPx * 0.15, textPx * 1.1);
  if (thickness < textPx * 0.3) {
    ctx.report({
      severity: 'error',
      code: 'TOO_DENSE',
      path: 'data.items',
      message: `${String(count)} bars do not fit in the ${ctx.layout} area of this frame`,
      hint: 'Use fewer items, drop the title, or use layout "full-screen".',
    });
  }
  const widest = Math.max(
    ...data.frames.flatMap((f) =>
      f.values.map((v) => estimateTextWidth(formatForSpeech(v, data.unit), textPx)),
    ),
  );
  return {
    rowHeight,
    thickness: Math.max(thickness, 4),
    barMax: Math.max(0, body.width - widest - textPx * 0.4),
    textPx,
  };
}

interface BarOptions {
  readonly data: BarRaceData;
  readonly ctx: FrameContext;
  readonly body: Box;
  readonly rows: Rows;
  readonly index: number;
  readonly value: number;
  readonly rank: number;
  readonly max: number;
  readonly accent: number;
}

function barItems(o: BarOptions): DisplayItem[] {
  const { data, ctx, body, rows, index } = o;
  const item = data.items[index];
  if (item === undefined) return [];
  const top = body.y + o.rank * rows.rowHeight;
  const label = textBlock(ctx, {
    text: item.label,
    path: `data.items[${String(index)}].label`,
    x: body.x,
    y: top,
    maxWidth: body.width,
    preferredPx: rows.textPx,
    font: bodyFont(ctx.theme),
  });
  const barY = top + lineHeight(rows.textPx);
  const width = scaleLinear().domain([0, o.max]).range([0, rows.barMax])(o.value);
  const isAccent = index === o.accent;
  const bar: DisplayItem = {
    kind: 'rect',
    x: body.x,
    y: barY,
    width,
    height: rows.thickness,
    fill: isAccent ? 'accent' : 'neutral',
    radius: rows.thickness * 0.2,
  };
  const value: DisplayItem = {
    kind: 'text',
    text: formatForSpeech(o.value, data.unit),
    x: body.x + width + rows.textPx * 0.3,
    y: Math.min(barY + (rows.thickness - rows.textPx) / 2, top + rows.rowHeight - rows.textPx),
    font: { ...displayFont(ctx.theme), sizePx: rows.textPx },
    align: 'left',
    color: isAccent ? 'accent' : 'text',
  };
  return [...label.items, ...(width < 1 ? [] : [bar]), value];
}

/** Position in the frames: linear in time, done at the end of the race, then held. */
function positionOf(data: BarRaceData, ctx: FrameContext): number {
  const { localMs, settleMs, exitStartMs } = ctx.motion;
  const raceEndMs = Math.max(settleMs, exitStartMs - HOLD_BEFORE_EXIT_MS);
  return (data.frames.length - 1) * clamp01(raceEndMs <= 0 ? 1 : localMs / raceEndMs);
}

function labelPx(ctx: FrameContext): number {
  return ctx.bodyPx * 1.25;
}

/** Width of the widest frame label, so the label never moves between frames. */
interface LabelSize {
  readonly text: string;
  readonly width: number;
}

function widestLabel(data: BarRaceData, px: number): LabelSize {
  const widths = data.frames.map((f) => ({ text: f.label, width: estimateTextWidth(f.label, px) }));
  return widths.reduce((a, b) => (b.width > a.width ? b : a));
}

/** The frame label, right-aligned on the header row (the title's first line), at low opacity. */
function frameLabelItems(ctx: FrameContext, y: number, label: LabelSize): DisplayItem[] {
  const block = textBlock(ctx, {
    text: label.text,
    path: 'data.frames',
    x: ctx.box.x + ctx.box.width,
    y,
    maxWidth: label.width + 1,
    preferredPx: labelPx(ctx),
    font: displayFont(ctx.theme),
    align: 'right',
    color: 'text',
  });
  return block.items.map((item) => ({ ...item, opacity: 0.35 }));
}

interface Header {
  readonly items: DisplayItem[];
  readonly body: Box;
  /** Top of the header row, where the frame label goes. */
  readonly labelY: number;
}

/** Title (in the width the label leaves) and header row; the body keeps the full box width. */
function headerOf(data: BarRaceData, ctx: FrameContext, widest: LabelSize): Header {
  const hasTitle = data.title !== undefined;
  const narrow = hasTitle
    ? { ...ctx.box, width: ctx.box.width - widest.width - Math.round(ctx.minTextPx * 0.5) }
    : ctx.box;
  const titled = withTitle(
    { ...ctx, box: narrow },
    data.title ?? widest.text,
    naturalHeight(data, ctx),
  );
  return {
    items: hasTitle ? titled.items : [],
    body: { ...titled.body, x: ctx.box.x, width: ctx.box.width },
    labelY: titled.items.find((i) => i.kind === 'text')?.y ?? titled.body.y,
  };
}

function naturalHeight(data: BarRaceData, ctx: FrameContext): number {
  const row = lineHeight(ctx.bodyPx) + ctx.bodyPx * 1.25;
  return row * data.items.length;
}

function frame(data: BarRaceData, ctx: FrameContext): DisplayItem[] {
  const widest = widestLabel(data, labelPx(ctx));
  const titled = headerOf(data, ctx, widest);
  const body = titled.body;
  const bodyCtx = { ...ctx, box: body };
  const rows = rowsOf(data, bodyCtx, body);
  const state = raceState(data, positionOf(data, ctx));
  const finalValues = data.frames.at(-1)?.values ?? [];
  const accent = highlightIndex(data.items, finalValues.indexOf(Math.max(...finalValues)));
  const max = Math.max(...state.values, 1e-9);
  // Fixed items order: only y changes, so the display list never reorders.
  const bars = data.items.flatMap((_, index) =>
    barItems({
      data,
      ctx: bodyCtx,
      body,
      rows,
      index,
      value: state.values[index] ?? 0,
      rank: state.ranks[index] ?? index,
      max,
      accent,
    }),
  );
  const label = frameLabelItems(ctx, titled.labelY, {
    text: state.frameLabel,
    width: widest.width,
  });
  return [...label, ...titled.items, ...bars];
}

export const barRaceTemplate = defineTemplate({
  id: 'bar-race',
  summary:
    'Bars that grow and overtake each other across 2–10 frames (years, months); one highlighted. Data: title?, unit?, items[{label, highlight?}], frames[{label, values[]}]',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: BarRaceSlots,
  example: {
    title: 'Monthly users',
    unit: 'k',
    items: [
      { label: 'Our app', highlight: true },
      { label: 'Rival A' },
      { label: 'Rival B' },
      { label: 'Rival C' },
    ],
    frames: [
      { label: '2021', values: [20, 60, 45, 30] },
      { label: '2022', values: [40, 62, 50, 38] },
      { label: '2023', values: [70, 66, 55, 41] },
      { label: '2024', values: [120, 70, 58, 44] },
    ],
  },
  check: (data) => checkOneHighlight(data.items, 'data.items'),
  frame,
});
