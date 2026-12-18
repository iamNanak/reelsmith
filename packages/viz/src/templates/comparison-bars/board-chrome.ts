import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import type { BoardState } from '../../layout/step-effects.js';
import { textBlock, type TextBlockOptions } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import type { ComparisonBarsData } from './slots.schema.js';

interface Sourced {
  readonly text: string;
  readonly path: string;
}

/** Texts the board's `title` (or `pill`) can show: the data's own and every action's. */
function actionTexts(data: ComparisonBarsData, kind: 'title' | 'pill'): Sourced[] {
  const own = kind === 'title' && data.title !== undefined ? [data.title] : [];
  return [
    ...own.map((text) => ({ text, path: 'data.title' })),
    ...(data.actions ?? []).flatMap((action, i) =>
      action.do === kind && action.text !== undefined
        ? [{ text: action.text, path: `data.actions[${String(i)}].text` }]
        : [],
    ),
  ];
}

function titleOptions(ctx: FrameContext, text: Sourced, y: number): TextBlockOptions {
  const { box } = ctx;
  return {
    ...text,
    x: box.x,
    y,
    maxWidth: box.width,
    preferredPx: ctx.bodyPx * 1.25,
    font: displayFont(ctx.theme),
    maxLines: 2,
  };
}

/** The tallest title the board can show (each is checked for fit), so the body never moves. */
function reservedTitle(ctx: FrameContext, data: ComparisonBarsData): string | undefined {
  let best: { text: string; height: number } | undefined;
  for (const text of actionTexts(data, 'title')) {
    const { height } = textBlock(ctx, titleOptions(ctx, text, ctx.box.y));
    if (best === undefined || height > best.height) best = { text: text.text, height };
  }
  return best?.text;
}

const PILL_PAD = { x: 0.6, y: 0.25 } as const;

function pillHeight(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.5) + lineHeight(ctx.bodyPx) + 2 * PILL_PAD.y * ctx.bodyPx;
}

function pillOptions(ctx: FrameContext, text: Sourced, top: number): TextBlockOptions {
  const centre = ctx.box.x + ctx.box.width / 2;
  return {
    ...text,
    x: centre,
    y: top + PILL_PAD.y * ctx.bodyPx,
    maxWidth: ctx.box.width - 2 * PILL_PAD.x * ctx.bodyPx,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    align: 'center',
    color: 'background',
  };
}

/** The data and its folded board state: what the chrome draws from. */
export interface BoardSource {
  readonly data: ComparisonBarsData;
  readonly board: BoardState;
}

function titleItems(ctx: FrameContext, { data, board }: BoardSource, top: number): DisplayItem[] {
  const block = (text: string | undefined, opacity: number): DisplayItem[] =>
    text === undefined || opacity <= 0
      ? []
      : textBlock(ctx, titleOptions(ctx, { text, path: 'data.title' }, top)).items.map((item) =>
          fadeItem(item, opacity),
        );
  const now = board.title;
  if (now === undefined) return block(data.title, 1);
  const before = now.prevText ?? data.title;
  return [...block(before, 1 - now.progress), ...block(now.text, now.progress)];
}

export interface BoardChrome {
  readonly titleItems: DisplayItem[];
  /** Where the bars go. */
  readonly rows: Box;
  /** Top of the pill, under the bars. */
  readonly pillTop: number;
}

/**
 * Title and pill room for a board with actions. The title area fits the tallest title any
 * action can set and the pill's room is kept only when an action shows one, so nothing moves.
 */
export function boardChrome(
  ctx: FrameContext,
  source: BoardSource,
  contentHeight: number,
): BoardChrome {
  const { data } = source;
  const pills = actionTexts(data, 'pill');
  for (const pill of pills) textBlock(ctx, pillOptions(ctx, pill, ctx.box.y));
  const pillRoom = pills.length > 0 ? pillHeight(ctx) : 0;
  const silent: FrameContext = { ...ctx, report: () => undefined };
  const titled = withTitle(silent, reservedTitle(ctx, data), contentHeight + pillRoom);
  const first = titled.items[0];
  const top = first?.kind === 'text' ? first.y : ctx.box.y;
  const rows = { ...titled.body, height: Math.max(0, titled.body.height - pillRoom) };
  return {
    titleItems: titleItems(silent, source, top),
    rows,
    pillTop: rows.y + rows.height + Math.round(ctx.minTextPx * 0.5),
  };
}

function onePill(ctx: FrameContext, text: string, top: number): DisplayItem[] {
  const silent: FrameContext = { ...ctx, report: () => undefined };
  const block = textBlock(silent, pillOptions(ctx, { text, path: 'data.actions' }, top));
  const width = block.width + 2 * PILL_PAD.x * ctx.bodyPx;
  const height = block.height + 2 * PILL_PAD.y * ctx.bodyPx;
  const shape: DisplayItem = {
    kind: 'rect',
    x: ctx.box.x + (ctx.box.width - width) / 2,
    y: top,
    width,
    height,
    fill: 'accent',
    radius: height / 2,
  };
  return [shape, ...block.items];
}

/** The pill under the bars: a rounded accent shape with the text, cross-faded from the last. */
export function pillItems(ctx: FrameContext, pill: BoardState['pill'], top: number): DisplayItem[] {
  if (pill === undefined) return [];
  const fade = (text: string | undefined, opacity: number): DisplayItem[] =>
    text === undefined || opacity <= 0
      ? []
      : onePill(ctx, text, top).map((item) => fadeItem(item, opacity));
  return [...fade(pill.prevText, 1 - pill.progress), ...fade(pill.text, pill.progress)];
}
