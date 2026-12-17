import type { DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { textBlock } from '../../layout/text-items.js';
import type { CommentData } from './slots.schema.js';

const DARK = '#111111ff';
const SOFT = '#333333ff';

function avatarItem(data: CommentData, at: { x: number; y: number; size: number }): DisplayItem {
  const { x, y, size } = at;
  const radius = size / 2;
  if (data.avatar !== undefined) {
    return {
      kind: 'image',
      ref: data.avatar,
      x,
      y,
      width: size,
      height: size,
      radius,
      cover: { zoom: 1, x: 0.5, y: 0.5 },
    };
  }
  return {
    kind: 'rect',
    x,
    y,
    width: size,
    height: size,
    radius,
    fill: 'accent',
    gradient: { from: 'accent', to: 'neutral', angleDeg: 135 },
  };
}

interface Metrics {
  readonly pad: number;
  readonly avatarSize: number;
  readonly innerWidth: number;
}

function commentMetrics(ctx: FrameContext): Metrics {
  const { box } = ctx;
  const pad = ctx.minTextPx * 0.5;
  const avatarSize = Math.min(ctx.bodyPx * 2.2, box.height * 0.25, box.width * 0.18);
  return { pad, avatarSize, innerWidth: box.width - 2 * pad };
}

function handleBlock(data: CommentData, ctx: FrameContext, m: Metrics) {
  return textBlock(ctx, {
    text: data.handle,
    path: 'data.handle',
    x: 0,
    y: 0,
    maxWidth: m.innerWidth - m.avatarSize - m.pad,
    preferredPx: ctx.bodyPx,
    font: { ...displayFont(ctx.theme), weight: 700 },
    color: DARK,
  });
}

function bodyBlock(data: CommentData, ctx: FrameContext, m: Metrics) {
  return textBlock(ctx, {
    text: data.text,
    path: 'data.text',
    x: 0,
    y: 0,
    maxWidth: m.innerWidth,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    maxLines: 8,
    color: SOFT,
  });
}

/** A white comment card: round avatar and bold handle on top, the comment under them. */
export function commentPieces(data: CommentData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const m = commentMetrics(ctx);
  const { pad, avatarSize } = m;
  const handle = handleBlock(data, ctx, m);
  const body = bodyBlock(data, ctx, m);
  const headRow = Math.max(avatarSize, handle.height);
  const height = 2 * pad + headRow + pad * 0.8 + body.height;
  const left = box.x + pad;
  const top = box.y + Math.max(0, (box.height - height) / 2);
  const card: DisplayItem = {
    kind: 'rect',
    x: box.x,
    y: top,
    width: box.width,
    height,
    radius: pad,
    fill: '#ffffffff',
  };
  const handleY = top + pad + (headRow - handle.height) / 2;
  const bodyY = top + pad + headRow + pad * 0.8;
  return [
    card,
    avatarItem(data, { x: left, y: top + pad + (headRow - avatarSize) / 2, size: avatarSize }),
    ...handle.items.map((i) => ({ ...i, x: left + avatarSize + pad, y: i.y + handleY })),
    ...body.items.map((i) => ({ ...i, x: left, y: i.y + bodyY })),
  ];
}
