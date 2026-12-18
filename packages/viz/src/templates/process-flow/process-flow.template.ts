import { fadeItem, type DisplayItem, type DisplayPath } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import { checkOneHighlight, highlightIndex } from '../../domain/slots.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { reportTooDense, revealProgress } from '../../layout/reveal.js';
import { linePathData } from '../../layout/shapes.js';
import { withTitle } from '../../layout/title.js';
import { flowGeometry, type FlowGeometry } from './flow-geometry.js';
import { ProcessFlowSlots, type ProcessFlowData } from './slots.schema.js';

interface Placed {
  readonly ctx: FrameContext;
  readonly geometry: FlowGeometry;
  /** Where the geometry's (0, 0) lands on the canvas. */
  readonly origin: { readonly x: number; readonly y: number };
}

function nodeAt(p: Placed, index: number): Box {
  const node = p.geometry.nodes[index] ?? { x: 0, y: 0, width: 0, height: 0 };
  return { ...node, x: node.x + p.origin.x, y: node.y + p.origin.y };
}

function nodeItems(p: Placed, index: number, accent: boolean): DisplayItem[] {
  const { ctx, geometry } = p;
  const node = nodeAt(p, index);
  const label = geometry.labels[index];
  const card: DisplayItem = {
    kind: 'rect',
    ...node,
    fill: accent ? 'accent' : 'neutral',
    radius: Math.round(ctx.minTextPx * 0.35),
    ...(accent ? {} : { opacity: 0.25 }),
  };
  const top = node.y + (node.height - (label?.height ?? 0)) / 2;
  const text = (label?.items ?? []).map((item) => ({
    ...item,
    x: node.x + node.width / 2,
    y: item.y + top,
    color: accent ? ('background' as const) : ('text' as const),
  }));
  return [card, ...text];
}

type Point = { readonly x: number; readonly y: number };

/** Where the arrow from node `index` to the next starts and ends, a little off both nodes. */
function arrowEnds(p: Placed, index: number): [Point, Point] {
  const from = nodeAt(p, index);
  const to = nodeAt(p, index + 1);
  const inset = Math.round(p.ctx.minTextPx * 0.12);
  if (p.geometry.horizontal) {
    const y = from.y + from.height / 2;
    return [
      { x: from.x + from.width + inset, y },
      { x: to.x - inset, y },
    ];
  }
  const x = from.x + from.width / 2;
  return [
    { x, y: from.y + from.height + inset },
    { x, y: to.y - inset },
  ];
}

/** The arrow head: a chevron pointing along the flow, ending at `tip`. */
function headPathData(tip: Point, size: number, horizontal: boolean): string {
  const a = { x: tip.x - size, y: tip.y - size };
  const b = horizontal
    ? { x: tip.x - size, y: tip.y + size }
    : { x: tip.x + size, y: tip.y - size };
  return `${linePathData(a, tip)}L${String(b.x)},${String(b.y)}`;
}

/** The arrow from node `index` to the next: a shaft that draws on, then its head. */
function arrowItems(p: Placed, index: number, progress: number): DisplayItem[] {
  const [start, end] = arrowEnds(p, index);
  const widthPx = Math.max(3, Math.round(p.ctx.bodyPx * 0.08));
  const stroke = { color: 'neutral', widthPx, cap: 'round' } as const;
  const head = Math.round(p.ctx.bodyPx * 0.22);
  const shaft: DisplayPath = {
    kind: 'path',
    d: linePathData(start, end),
    stroke,
    trim: { start: 0, end: progress },
  };
  const tip: DisplayPath = {
    kind: 'path',
    d: headPathData(end, head, p.geometry.horizontal),
    stroke,
    opacity: progress >= 1 ? 1 : 0,
  };
  return [shaft, tip];
}

function placed(data: ProcessFlowData, ctx: FrameContext): Placed {
  const room = withTitle(ctx, data.title).body;
  const geometry = flowGeometry(data, ctx, room);
  const titled = withTitle(ctx, data.title, geometry.height);
  if (geometry.height > titled.body.height || geometry.width > titled.body.width) {
    reportTooDense(ctx, 'data.nodes', `${String(data.nodes.length)} nodes`);
  }
  const x = titled.body.x + Math.max(0, (titled.body.width - geometry.width) / 2);
  return { ctx, geometry, origin: { x: Math.round(x), y: titled.body.y } };
}

function frame(data: ProcessFlowData, ctx: FrameContext): DisplayItem[] {
  const p = placed(data, ctx);
  const count = data.nodes.length;
  const accent = highlightIndex(data.nodes, count - 1);
  const parts = data.nodes.flatMap((_, index) => {
    const shown = revealProgress(ctx, index, count);
    const arrow = index === 0 ? [] : arrowItems(p, index - 1, shown);
    const node = nodeItems(p, index, index === accent).map((item) => fadeItem(item, shown));
    return shown <= 0 ? [] : [...arrow, ...node];
  });
  return [...withTitle(ctx, data.title, p.geometry.height).items, ...parts];
}

export const processFlowTemplate = defineTemplate({
  id: 'process-flow',
  summary:
    'A process diagram: named stages in order joined by arrows, appearing one by one as they are named; one stage highlighted (else the last). A column on tall frames, a row on wide ones. Data: title?, nodes[2–5]{label (≤ 24 chars), highlight?}',
  layouts: ['full-screen', 'split', 'face-circle', 'behind-speaker'],
  slots: ProcessFlowSlots,
  example: {
    title: 'The workflow',
    nodes: [{ label: 'Record' }, { label: 'Edit plan' }, { label: 'Render' }],
  },
  check: (data) => checkOneHighlight(data.nodes, 'data.nodes'),
  frame,
});
