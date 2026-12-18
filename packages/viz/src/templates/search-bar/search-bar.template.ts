import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress, ENTRY_MS } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { estimateTextWidth, fitText, lineHeight } from '../../domain/text-fit.js';
import { queryTail } from './query-tail.js';
import { SearchBarSlots, type SearchBarData } from './slots.schema.js';

const WHITE = '#ffffffff';
const INK = '#202124ff';
const ICON = '#5f6368ff';
const CARET = '#1a73e8ff';

interface Bar {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A magnifier: a ring and a short handle, as two paths centred on (cx, cy). */
function magnifier(at: { cx: number; cy: number }, r: number, opacity: number): DisplayItem[] {
  const { cx, cy } = at;
  const stroke = { color: ICON, widthPx: Math.max(2, r * 0.3), cap: 'round' } as const;
  const ring = `M${String(cx - r)},${String(cy)}A${String(r)},${String(r)},0,1,0,${String(cx + r)},${String(cy)}A${String(r)},${String(r)},0,1,0,${String(cx - r)},${String(cy)}`;
  const handle = `M${String(cx + r * 0.7)},${String(cy + r * 0.7)}L${String(cx + r * 1.6)},${String(cy + r * 1.6)}`;
  return [
    { kind: 'path', d: ring, stroke, opacity },
    { kind: 'path', d: handle, stroke, opacity },
  ];
}

const MAX_LINES = 2;
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const clustersOf = (text: string): string[] => [...GRAPHEMES.segment(text)].map((p) => p.segment);

interface Wrapped {
  readonly lines: readonly string[];
  readonly sizePx: number;
}

/**
 * The text on at most two lines at the largest size that fits. Text too long even at the
 * minimum size keeps its tail (like a real search box) instead of being an error.
 */
function wrap(text: string, ctx: FrameContext, maxWidth: number): Wrapped {
  const minPx = Math.ceil(ctx.minTextPx);
  const options = { maxWidth, preferredPx: ctx.bodyPx, minPx, maxLines: MAX_LINES };
  const fitted = fitText({ text, ...options });
  if (fitted.fits) return fitted;
  const cut = queryTail(text, minPx, maxWidth * MAX_LINES * 0.85);
  return fitText({ text: cut, ...options });
}

/** Share of the query typed: linear from the end of the entry to the stressed word. */
function typedShare(ctx: FrameContext): number {
  const { localMs, settleMs } = ctx.motion;
  if (settleMs <= ENTRY_MS) return localMs >= settleMs ? 1 : 0;
  return Math.min(1, Math.max(0, (localMs - ENTRY_MS) / (settleMs - ENTRY_MS)));
}

function textLines(
  ctx: FrameContext,
  wrapped: Wrapped,
  at: { x: number; y: number; opacity?: number },
): DisplayItem[] {
  const font = bodyFont(ctx.theme);
  return wrapped.lines.map((line, i): DisplayItem => ({
    kind: 'text',
    text: line,
    x: at.x,
    y: at.y + i * lineHeight(wrapped.sizePx),
    font: { family: font.family, weight: font.weight, sizePx: wrapped.sizePx },
    align: 'left',
    color: INK,
    ...(at.opacity === undefined ? {} : { opacity: at.opacity }),
  }));
}

/** Height of a wrapped block plus the padding around it. */
function blockHeight(wrapped: Wrapped, pad: number): number {
  return wrapped.lines.length * lineHeight(wrapped.sizePx) + pad * 2;
}

const barHeight = (ctx: FrameContext, w: Wrapped): number =>
  Math.max(ctx.bodyPx * 1.8, blockHeight(w, ctx.bodyPx * 0.3));

/** Where the bar's text starts and how wide it may be. */
function barText(ctx: FrameContext, bar: Bar): { x: number; maxWidth: number; r: number } {
  const r = ctx.bodyPx * 0.28;
  const padX = ctx.bodyPx * 0.9;
  const x = bar.x + padX + r * 3;
  return { x, maxWidth: bar.x + bar.width - padX - x, r };
}

/** The wrapped query, cut to the typed share (by characters, line after line). */
function typedLines(query: Wrapped, share: number): Wrapped {
  const total = query.lines.reduce((n, l) => n + clustersOf(l).length, 0);
  let left = Math.ceil(share * total);
  const lines = query.lines.map((line) => {
    const clusters = clustersOf(line);
    const take = Math.min(left, clusters.length);
    left -= take;
    return clusters.slice(0, take).join('');
  });
  return { ...query, lines: lines.filter((l) => l !== '') };
}

function barItems(ctx: FrameContext, query: Wrapped, bar: Bar): DisplayItem[] {
  const { x, r } = barText(ctx, bar);
  const share = typedShare(ctx);
  const typed = typedLines(query, share);
  const lineH = lineHeight(query.sizePx);
  const top = bar.y + (bar.height - query.lines.length * lineH) / 2;
  const items: DisplayItem[] = [
    { kind: 'rect', ...bar, fill: WHITE, radius: Math.min(bar.height / 2, ctx.bodyPx * 0.9) },
    ...magnifier(
      { cx: bar.x + (x - bar.x) / 2 - r * 1.2, cy: bar.y + bar.height / 2 - r * 0.2 },
      r,
      1,
    ),
    ...textLines(ctx, typed, { x, y: top }),
  ];
  if (share < 1) {
    const last = typed.lines[typed.lines.length - 1] ?? '';
    const width = Math.max(2, query.sizePx * 0.08);
    items.push({
      kind: 'rect',
      x: x + estimateTextWidth(last, query.sizePx) + width,
      y: top + Math.max(0, typed.lines.length - 1) * lineH,
      width,
      height: query.sizePx * 1.05,
      fill: CARET,
    });
  }
  return items;
}

interface Panel {
  readonly bar: Bar;
  readonly top: number;
  readonly rows: readonly Wrapped[];
  readonly rowHeights: readonly number[];
}

function rowItems(ctx: FrameContext, panel: Panel, index: number): DisplayItem[] {
  const row = panel.rows[index];
  if (row === undefined) return [];
  const { settleMs, timing, localMs } = ctx.motion;
  const count = panel.rows.length;
  const start = settleMs + staggerOffset(timing, index, count);
  const progress = easedProgress(localMs, start, start + timing.itemInMs);
  if (progress <= 0) return [];
  const { bar } = panel;
  const above = panel.rowHeights.slice(0, index).reduce((a, b) => a + b, 0);
  const y = panel.top + above;
  const height = panel.rowHeights[index] ?? 0;
  const { x, r } = barText(ctx, bar);
  const lit =
    index === 0
      ? easedProgress(localMs, settleMs + timing.itemInMs, settleMs + 2 * timing.itemInMs)
      : 0;
  const items: DisplayItem[] = [];
  if (lit > 0) {
    items.push({
      kind: 'rect',
      x: bar.x,
      y,
      width: bar.width,
      height,
      fill: 'accent',
      opacity: 0.2 * lit,
    });
  }
  items.push(
    ...magnifier(
      { cx: bar.x + (x - bar.x) / 2 - r * 1.2, cy: y + height / 2 - r * 0.2 },
      r,
      progress,
    ),
  );
  const textTop = y + (height - row.lines.length * lineHeight(row.sizePx)) / 2;
  items.push(...textLines(ctx, row, { x, y: textTop, opacity: progress }));
  return items;
}

function panelItems(ctx: FrameContext, panel: Panel): DisplayItem[] {
  const { settleMs, timing, localMs } = ctx.motion;
  const fade = easedProgress(localMs, settleMs, settleMs + timing.itemInMs);
  if (fade <= 0 || panel.rows.length === 0) return [];
  const { bar } = panel;
  const height = panel.rowHeights.reduce((a, b) => a + b, 0);
  const back: DisplayItem = {
    kind: 'rect',
    x: bar.x,
    y: panel.top,
    width: bar.width,
    height,
    fill: WHITE,
    radius: Math.min(ctx.bodyPx * 0.9, height / 2),
    opacity: fade,
  };
  return [back, ...panel.rows.flatMap((_, i) => rowItems(ctx, panel, i))];
}

function frame(data: SearchBarData, ctx: FrameContext): DisplayItem[] {
  const probe: Bar = { x: ctx.box.x, y: 0, width: ctx.box.width, height: 0 };
  const { maxWidth } = barText(ctx, probe);
  const query = wrap(data.query, ctx, maxWidth);
  const rows = (data.suggestions ?? []).map((text) => wrap(text, ctx, maxWidth));
  const rowHeights = rows.map((row) => blockHeight(row, ctx.bodyPx * 0.25));
  const height = barHeight(ctx, query);
  const gap = rows.length === 0 ? 0 : ctx.bodyPx * 0.3;
  const total = height + gap + rowHeights.reduce((a, b) => a + b, 0);
  if (total > ctx.box.height) {
    ctx.report({
      severity: 'error',
      code: 'TOO_DENSE',
      path: 'data.suggestions',
      message: `the query and suggestions do not fit the ${ctx.layout} area`,
      hint: 'Use fewer or shorter suggestions, or layout "full-screen".',
    });
  }
  const top = ctx.box.y + Math.max(0, (ctx.box.height - total) / 2);
  const bar: Bar = { x: ctx.box.x, y: top, width: ctx.box.width, height };
  const panel: Panel = { bar, top: top + height + gap, rows, rowHeights };
  return [...barItems(ctx, query, bar), ...panelItems(ctx, panel)];
}

export const searchBarTemplate = defineTemplate({
  id: 'search-bar',
  summary:
    'A plain search box that types a query, then 0–3 suggestions drop in and the first lights up. Data: query, suggestions?',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: SearchBarSlots,
  example: {
    query: 'best AI agent for coding',
    suggestions: ['best AI agent for coding free', 'best AI agent for coding 2026'],
  },
  frame,
});
