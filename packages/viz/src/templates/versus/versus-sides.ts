import { pictureItems } from '../../domain/picture.js';
import type { DisplayItem, DisplayRect } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import type { VersusSideData } from './slots.schema.js';
import type { SideName, SlotText } from './versus-texts.js';

/** The value box: one text size for every text it may show, wide enough for the widest. */
export interface ValueLayout {
  readonly px: number;
  readonly width: number;
  readonly height: number;
}

/** A placed value box and its text size. */
export type ValueBox = Box & { readonly px: number };

/** One side's text, centred on x = 0 from y = 0, and the card height it needs. */
export interface SideLayout {
  readonly label: TextBlock;
  readonly value?: ValueLayout;
  readonly points: readonly TextBlock[];
  readonly height: number;
  /** Side of the square picture kept above the label; missing means no picture. */
  readonly pictureSide?: number;
}

function sidePadding(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.25);
}

function pointGap(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.1);
}

/** Room around the text inside the value box. */
export function valuePadding(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.2);
}

/** Room under the picture, the same gap the points use. */
export function pictureGap(ctx: FrameContext): number {
  return pointGap(ctx);
}

/**
 * The picture side shared by the sides that have one: at most half a card wide and at most 0.35
 * of the card height, which is at least the shortest such side's text plus the picture and gap.
 * Short text never shrinks it below `minSide`: the caller's own room cap decides if that fits.
 */
export function pictureSideOf(
  ctx: FrameContext,
  o: {
    readonly cardWidth: number;
    readonly textHeights: readonly number[];
    readonly minSide: number;
  },
): number {
  const room = Math.min(...o.textHeights) + pictureGap(ctx);
  const fromText = Math.max(o.minSide, (room * 0.35) / 0.65);
  return Math.floor(Math.min(o.cardWidth * 0.5, fromText));
}

/** The layout with a picture of this side kept above the label. */
export function withPicture(ctx: FrameContext, layout: SideLayout, side: number): SideLayout {
  return { ...layout, pictureSide: side, height: layout.height + side + pictureGap(ctx) };
}

interface SideOptions {
  readonly side: VersusSideData;
  readonly name: SideName;
  /** Card width. */
  readonly width: number;
  /** Size for the points; the label is a little larger. */
  readonly px: number;
  /** Every text the value box may show; empty or missing means no value box. */
  readonly values?: readonly SlotText[];
}

function valueLayout(
  ctx: FrameContext,
  o: { readonly values: readonly SlotText[]; readonly maxWidth: number; readonly px: number },
): ValueLayout | undefined {
  const { values, maxWidth, px } = o;
  if (values.length === 0) return undefined;
  const pad = valuePadding(ctx);
  const fitted = values.map(({ text, path }) =>
    textBlock(ctx, {
      ...{ text, path, x: 0, y: 0, maxWidth: maxWidth - 2 * pad },
      preferredPx: Math.round(px * 1.3),
      font: displayFont(ctx.theme),
    }),
  );
  const size = Math.min(...fitted.map((b) => b.sizePx));
  const widest = Math.max(...values.map(({ text }) => estimateTextWidth(text, size)));
  return { px: size, width: Math.ceil(widest) + 2 * pad, height: lineHeight(size) + 2 * pad };
}

export function sideLayout(ctx: FrameContext, o: SideOptions): SideLayout {
  const maxWidth = o.width - 2 * sidePadding(ctx);
  const common = { x: 0, y: 0, maxWidth, maxLines: 2, align: 'center' } as const;
  const label = textBlock(ctx, {
    ...common,
    text: o.side.label,
    path: `data.${o.name}.label`,
    preferredPx: Math.round(o.px * 1.1),
    font: displayFont(ctx.theme),
  });
  const value = valueLayout(ctx, { values: o.values ?? [], maxWidth, px: o.px });
  const points = (o.side.points ?? []).map((text, index) =>
    textBlock(ctx, {
      ...common,
      text,
      path: `data.${o.name}.points[${String(index)}]`,
      preferredPx: o.px,
      font: bodyFont(ctx.theme),
    }),
  );
  const pointsHeight = points.reduce((sum, p) => sum + pointGap(ctx) + p.height, 0);
  const valueHeight = value === undefined ? 0 : value.height + pointGap(ctx);
  const height = label.height + valueHeight + pointsHeight + 2 * sidePadding(ctx);
  return { label, points, height, ...(value === undefined ? {} : { value }) };
}

interface PlacedSide {
  readonly layout: SideLayout;
  readonly card: Box;
  readonly accent: boolean;
}

/** A side's items in drawing order; the value box is a place the caller fills. */
export interface SideParts {
  readonly card: DisplayRect;
  /** Where the picture goes, when the side has one. */
  readonly picture?: Box;
  readonly label: readonly DisplayItem[];
  readonly valueBox?: ValueBox;
  readonly points: readonly DisplayItem[];
}

/** The card and its text, the text block centred in the card. */
export function sideParts(ctx: FrameContext, s: PlacedSide): SideParts {
  const { card, layout } = s;
  const content = layout.height - 2 * sidePadding(ctx);
  let top = card.y + (card.height - content) / 2;
  const x = card.x + card.width / 2;
  const place = (block: TextBlock, color: 'accent' | 'text'): DisplayItem[] => {
    const items = block.items.map((item) => ({ ...item, x, y: item.y + top, color }));
    top += block.height + pointGap(ctx);
    return items;
  };
  const side = layout.pictureSide;
  const picture: Box | undefined =
    side === undefined ? undefined : { x: x - side / 2, y: top, width: side, height: side };
  if (side !== undefined) top += side + pictureGap(ctx);
  const rect: DisplayRect = {
    kind: 'rect',
    ...card,
    fill: 'neutral',
    radius: Math.round(ctx.minTextPx * 0.4),
    opacity: 0.2,
  };
  const label = place(layout.label, s.accent ? 'accent' : 'text');
  const base = { card: rect, label, ...(picture === undefined ? {} : { picture }) };
  const { value } = layout;
  if (value === undefined)
    return { ...base, points: layout.points.flatMap((p) => place(p, 'text')) };
  const valueBox: ValueBox = { x: x - value.width / 2, y: top, ...value };
  top += value.height + pointGap(ctx);
  return { ...base, valueBox, points: layout.points.flatMap((p) => place(p, 'text')) };
}

/** The side's picture items, drawn in the text colour so the label keeps the one accent. */
export function pictureOf(parts: SideParts, side: VersusSideData): DisplayItem[] {
  if (parts.picture === undefined || side.image === undefined) return [];
  return pictureItems(side.image, { box: parts.picture, color: 'text' });
}
