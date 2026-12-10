import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import type { ProcessFlowData } from './slots.schema.js';

/** Node boxes in order, at a top-left of (0, 0), and the room they take together. */
export interface FlowGeometry {
  readonly horizontal: boolean;
  readonly nodes: readonly Box[];
  /** Each label, centred on x = 0 and starting at y = 0. */
  readonly labels: readonly TextBlock[];
  readonly width: number;
  readonly height: number;
  readonly padding: number;
}

export function arrowLength(ctx: FrameContext, horizontal: boolean): number {
  return Math.round(ctx.minTextPx * (horizontal ? 1.5 : 0.75));
}

function labelBlocks(data: ProcessFlowData, ctx: FrameContext, width: number): TextBlock[] {
  return data.nodes.map((node, index) =>
    textBlock(ctx, {
      text: node.label,
      path: `data.nodes[${String(index)}].label`,
      ...{ x: 0, y: 0, maxWidth: width },
      preferredPx: ctx.bodyPx,
      font: bodyFont(ctx.theme),
      maxLines: width < ctx.minTextPx * 7 ? 3 : 2,
      align: 'center',
    }),
  );
}

/** A row on wide frames, a column on tall and square-ish ones. */
export function isHorizontal(ctx: FrameContext): boolean {
  return ctx.size.width > ctx.size.height;
}

/** Node width: the share of the row each node gets, capped so short labels do not sprawl. */
function nodeWidth(ctx: FrameContext, body: Box, count: number): number {
  if (!isHorizontal(ctx)) return Math.min(body.width, ctx.minTextPx * 11);
  const share = (body.width - (count - 1) * arrowLength(ctx, true)) / count;
  return Math.min(share, ctx.minTextPx * 8);
}

/** Lays the nodes out in a column on tall frames and a row on wide ones, all the same size. */
export function flowGeometry(data: ProcessFlowData, ctx: FrameContext, body: Box): FlowGeometry {
  const horizontal = isHorizontal(ctx);
  const count = data.nodes.length;
  const padding = Math.round(ctx.minTextPx * 0.3);
  const width = Math.round(nodeWidth(ctx, body, count));
  const labels = labelBlocks(data, ctx, width - 2 * padding);
  const height = Math.max(...labels.map((label) => label.height)) + 2 * padding;
  const arrow = arrowLength(ctx, horizontal);
  const nodes = labels.map((_, i) => ({
    x: horizontal ? i * (width + arrow) : 0,
    y: horizontal ? 0 : i * (height + arrow),
    width,
    height,
  }));
  return {
    horizontal,
    nodes,
    labels,
    width: horizontal ? count * width + (count - 1) * arrow : width,
    height: horizontal ? height : count * height + (count - 1) * arrow,
    padding,
  };
}
