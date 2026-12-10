import type { DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import type { VersusSideData } from './slots.schema.js';

export type SideName = 'left' | 'right';

/** One side's text, centred on x = 0 from y = 0, and the card height it needs. */
export interface SideLayout {
  readonly label: TextBlock;
  readonly points: readonly TextBlock[];
  readonly height: number;
}

export function sidePadding(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.25);
}

function pointGap(ctx: FrameContext): number {
  return Math.round(ctx.minTextPx * 0.1);
}

interface SideOptions {
  readonly side: VersusSideData;
  readonly name: SideName;
  /** Card width. */
  readonly width: number;
  /** Size for the points; the label is a little larger. */
  readonly px: number;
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
  return { label, points, height: label.height + pointsHeight + 2 * sidePadding(ctx) };
}

interface PlacedSide {
  readonly layout: SideLayout;
  readonly card: Box;
  readonly accent: boolean;
}

/** The card and its text, the text block centred in the card. */
export function sideItems(ctx: FrameContext, s: PlacedSide): DisplayItem[] {
  const { card, layout } = s;
  const content = layout.height - 2 * sidePadding(ctx);
  let top = card.y + (card.height - content) / 2;
  const x = card.x + card.width / 2;
  const place = (block: TextBlock, color: 'accent' | 'text'): DisplayItem[] => {
    const items = block.items.map((item) => ({ ...item, x, y: item.y + top, color }));
    top += block.height + pointGap(ctx);
    return items;
  };
  const rect: DisplayItem = {
    kind: 'rect',
    ...card,
    fill: 'neutral',
    radius: Math.round(ctx.minTextPx * 0.4),
    opacity: 0.2,
  };
  const label = place(layout.label, s.accent ? 'accent' : 'text');
  return [rect, ...label, ...layout.points.flatMap((p) => place(p, 'text'))];
}
