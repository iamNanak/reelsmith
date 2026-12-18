import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { lineHeight } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import type { BoardText } from '../../layout/step-effects.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import type { SlotText } from './versus-texts.js';

/**
 * The title room is kept for: the candidate that leaves the least body room, so a `title`
 * action never pushes the cards when it lands. With only the data's title, that title.
 */
export function reserveTitle(ctx: FrameContext, titles: readonly SlotText[]): string | undefined {
  let best: string | undefined;
  let room = Number.POSITIVE_INFINITY;
  for (const { text } of titles) {
    const body = withTitle(ctx, text).body.height;
    if (body < room) [best, room] = [text, body];
  }
  return best;
}

interface TitleDraw {
  readonly own?: string;
  readonly title?: BoardText;
  /** The content height and where the body starts once the reserved title is placed. */
  readonly contentHeight: number;
  readonly bodyY: number;
}

/** One title text, sat directly over the body the reserved title made. */
function placedTitle(ctx: FrameContext, text: string, d: TitleDraw): DisplayItem[] {
  const own = withTitle(ctx, text, d.contentHeight);
  const dy = d.bodyY - own.body.y;
  return own.items.map((item) => (item.kind === 'text' ? { ...item, y: item.y + dy } : item));
}

/** The data's title, cross-faded to each `title` action's text as it lands. */
export function titleItems(ctx: FrameContext, d: TitleDraw): DisplayItem[] {
  const next = d.title;
  const before = next === undefined ? d.own : (next.prevText ?? d.own);
  const old = before === undefined ? [] : placedTitle(ctx, before, d);
  if (next === undefined || next.text === before) return old;
  const fresh = placedTitle(ctx, next.text, d);
  if (next.progress >= 1) return fresh;
  const fading = old.map((i) => fadeItem(i, 1 - next.progress));
  return [...fading, ...fresh.map((i) => fadeItem(i, next.progress))];
}

export interface PillLayout {
  readonly px: number;
  /** Room kept for the tallest pill text (one or two lines). */
  readonly height: number;
  readonly maxWidth: number;
  /** Room above the pill, between it and the cards. */
  readonly gap: number;
}

function pillPadding(ctx: FrameContext): { x: number; y: number } {
  return { x: Math.round(ctx.minTextPx * 0.5), y: Math.round(ctx.minTextPx * 0.2) };
}

function pillText(ctx: FrameContext, t: SlotText, o: { maxWidth: number; px: number }): TextBlock {
  return textBlock(ctx, {
    ...{ text: t.text, path: t.path, x: 0, y: 0, maxWidth: o.maxWidth, maxLines: 2 },
    preferredPx: o.px,
    font: bodyFont(ctx.theme),
    align: 'center',
    color: 'background',
  });
}

/** One text size for every pill text (up to 2 lines), room for the tallest; none without pills. */
export function pillLayout(
  ctx: FrameContext,
  pills: readonly SlotText[],
  boxWidth: number,
): PillLayout | undefined {
  if (pills.length === 0) return undefined;
  const pad = pillPadding(ctx);
  const maxWidth = boxWidth - 2 * pad.x;
  const px = Math.min(...pills.map((t) => pillText(ctx, t, { maxWidth, px: ctx.bodyPx }).sizePx));
  const tallest = Math.max(...pills.map((t) => pillText(ctx, t, { maxWidth, px }).height));
  return { px, maxWidth, height: tallest + 2 * pad.y, gap: Math.round(ctx.minTextPx * 0.4) };
}

/** The pill: a rounded `win` rect with its text, centred under the cards, fading in. */
type PillAt = { readonly layout: PillLayout; readonly centerX: number; readonly top: number };

function onePill(ctx: FrameContext, text: string, at: PillAt): DisplayItem[] {
  const pad = pillPadding(ctx);
  const { px, maxWidth } = at.layout;
  const block = pillText(ctx, { text, path: 'data.actions' }, { maxWidth, px });
  const width = Math.ceil(block.width) + 2 * pad.x;
  const height = block.height + 2 * pad.y;
  const rect: DisplayItem = {
    kind: 'rect',
    ...{ x: at.centerX - width / 2, y: at.top, width, height },
    fill: 'win',
    radius: Math.round((lineHeight(block.sizePx) + 2 * pad.y) / 2),
  };
  const lines = block.items.map((item) => ({ ...item, x: at.centerX, y: item.y + at.top + pad.y }));
  return [rect, ...lines];
}

/**
 * The pill: a rounded `win` rect with its text, centred under the cards. The first fades in;
 * a later one cross-fades from the one before.
 */
export function pillItems(ctx: FrameContext, pill: BoardText, at: PillAt): DisplayItem[] {
  const fresh = onePill(ctx, pill.text, at).map((i) => fadeItem(i, pill.progress));
  const { prevText } = pill;
  if (prevText === undefined || prevText === pill.text || pill.progress >= 1) return fresh;
  const old = onePill(ctx, prevText, at).map((i) => fadeItem(i, 1 - pill.progress));
  return [...old, ...fresh];
}
