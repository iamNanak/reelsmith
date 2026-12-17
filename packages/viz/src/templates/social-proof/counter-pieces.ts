import type { DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { displayFont } from '../../domain/theme.js';
import { formatLike } from '../../domain/number-format.js';
import { textBlock } from '../../layout/text-items.js';
import type { FollowersData, LikesData } from './slots.schema.js';

type CounterData = FollowersData | LikesData;

function startOf(data: CounterData): number {
  return data.kind === 'followers' ? data.from : 0;
}

function endOf(data: CounterData): number {
  return data.kind === 'followers' ? data.to : data.count;
}

function finalText(data: CounterData): string {
  const base = `${formatLike(endOf(data), endOf(data))} ${data.label}`;
  if (data.kind === 'followers' && data.milestone !== undefined && data.to >= data.from) {
    return base.length >= data.milestone.length ? base : data.milestone;
  }
  return base;
}

function shownText(data: CounterData, ctx: FrameContext): string {
  const { localMs, settleMs, value } = ctx.motion;
  const reached = localMs >= settleMs;
  if (
    reached &&
    data.kind === 'followers' &&
    data.milestone !== undefined &&
    data.to >= data.from
  ) {
    return data.milestone;
  }
  const now = Math.round(startOf(data) + (endOf(data) - startOf(data)) * value);
  return `${formatLike(now, endOf(data))} ${data.label}`;
}

/** A pill with "{count} {label}" that ticks to its final value; the milestone replaces it. */
export function counterPieces(data: CounterData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const pad = ctx.minTextPx * 0.9;
  const block = textBlock(ctx, {
    text: finalText(data),
    path: 'data.label',
    x: 0,
    y: 0,
    maxWidth: box.width - 2 * pad,
    preferredPx: ctx.bodyPx * 2.2,
    font: displayFont(ctx.theme),
    align: 'center',
    color: 'accent',
  });
  const width = Math.min(box.width, block.width + 2 * pad);
  const height = block.height + 2 * pad;
  const top = box.y + (box.height - height) / 2;
  const centre = box.x + box.width / 2;
  const text = shownText(data, ctx);
  return [
    {
      kind: 'rect',
      x: centre - width / 2,
      y: top,
      width,
      height,
      radius: height / 2,
      fill: 'background',
    },
    ...block.items.map((i) => ({ ...i, text, x: centre, y: i.y + top + pad })),
  ];
}
