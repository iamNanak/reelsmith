import {
  fadeItem,
  type DisplayItem,
  type DisplayText,
  type ThemeToken,
} from '../../domain/display-list.js';
import { applyEntrance, entranceMs } from '../../domain/entrances.js';
import { easedProgress } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { formatLike } from '../../domain/number-format.js';
import type { FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import { revealTexts, type BoardState, type TargetState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { accentIndex, naturalHeight, rowsLayout, type RowsLayout } from './bars-layout.js';
import { boardChrome, pillItems } from './board-chrome.js';
import type { ComparisonBarsData } from './slots.schema.js';

/** Shown on a bar whose value waits for its word. */
const UNKNOWN = '?';
/** Opacity of the empty track under a bar that waits for its word. */
const TRACK_OPACITY = 0.25;

interface BoardRow {
  readonly data: ComparisonBarsData;
  readonly ctx: FrameContext;
  readonly rows: RowsLayout;
  readonly index: number;
  readonly accent: number;
  readonly board: BoardState;
  /** Labels with their own `reveal`: they wait for it instead of growing with the visual. */
  readonly waitsFor: ReadonlySet<string>;
}

/** The reveal texts aimed at each label, and the labels that wait for a reveal. */
function reveals(data: ComparisonBarsData): { waitsFor: Set<string>; texts: string[] } {
  const labels = new Set(data.items.map((item) => item.label));
  const aimed = (data.actions ?? []).filter(
    (action) => action.do === 'reveal' && action.target !== undefined && labels.has(action.target),
  );
  return {
    waitsFor: new Set(aimed.map((action) => action.target ?? '')),
    texts: data.items.flatMap((item) => revealTexts(data.actions, item.label)),
  };
}

/** The bar's colour: a win or lose tone once it starts, else accent for the accent item. */
function fillOf(state: TargetState, isAccent: boolean): ThemeToken {
  if (state.tone !== undefined && state.tone.progress > 0) return state.tone.token;
  return isAccent ? 'accent' : 'neutral';
}

/** A new value pops in with the named `pop` entrance (peak ≤ 1.12) over `progress`. */
function popped(item: DisplayText, progress: number, ctx: FrameContext): DisplayItem[] {
  const { durationMs } = ctx.motion;
  const sizePx = item.font.sizePx;
  const box = { x: item.x, y: item.y, width: estimateTextWidth(item.text, sizePx), height: sizePx };
  const localMs = progress * entranceMs('pop', durationMs);
  return applyEntrance({ items: [item], name: 'pop', localMs, durationMs, box });
}

interface ValueAt {
  readonly x: number;
  readonly y: number;
  readonly progress: number;
  readonly color: ThemeToken;
}

/** "?" while waiting; then the count-up number, swapped (cross-faded) for a revealed text. */
function valueItems(row: BoardRow, state: TargetState, at: ValueAt): DisplayItem[] {
  const { data, ctx, rows } = row;
  const item = data.items[row.index];
  if (item === undefined) return [];
  const font = { ...displayFont(ctx.theme), sizePx: rows.textPx };
  const text = (shown: string, color: ThemeToken): DisplayText => ({
    ...{ kind: 'text', text: shown, x: at.x, y: at.y, font, align: 'left', color },
  });
  if (state.waiting) return [text(UNKNOWN, 'text')];
  const number = text(formatLike(item.value * at.progress, item.value, data.unit), at.color);
  const own = row.waitsFor.has(item.label);
  if (state.text === undefined) return own ? popped(number, state.shown, ctx) : [number];
  const textIn = state.textIn ?? 1;
  const was = state.prevText === undefined ? number : text(state.prevText, at.color);
  const before = textIn >= 1 ? [] : [fadeItem(was, 1 - textIn)];
  const after = popped(text(state.text, at.color), textIn, ctx).map((i) => fadeItem(i, textIn));
  return [...before, ...after];
}

/** The bar's grow progress: its own reveal's, else today's stagger to the stressed word. */
function growOf(row: BoardRow, state: TargetState, label: string): number {
  if (row.waitsFor.has(label)) return state.shown;
  const { motion } = row.ctx;
  const delay = staggerOffset(motion.timing, row.index, row.data.items.length);
  return easedProgress(motion.localMs, delay, motion.settleMs);
}

function boardRow(row: BoardRow): DisplayItem[] {
  const { data, ctx, rows, index } = row;
  const item = data.items[index];
  if (item === undefined) return [];
  const state = row.board.target(item.label);
  const label = textBlock(ctx, {
    text: item.label,
    path: `data.items[${String(index)}].label`,
    ...{ x: ctx.box.x, y: rows.band(index), maxWidth: ctx.box.width },
    ...{ preferredPx: rows.textPx, font: bodyFont(ctx.theme) },
  });
  const progress = growOf(row, state, item.label);
  const y = rows.band(index) + lineHeight(rows.textPx);
  const width = rows.barX(item.value * progress);
  const fill = fillOf(state, index === row.accent);
  const bar = {
    kind: 'rect',
    x: ctx.box.x,
    y,
    height: rows.thickness,
    radius: rows.thickness * 0.2,
  } as const;
  const trackOpacity = row.waitsFor.has(item.label) ? TRACK_OPACITY * (1 - state.shown) : 0;
  const value = valueItems(row, state, {
    ...{ x: ctx.box.x + width + rows.textPx * 0.3, y: y + (rows.thickness - rows.textPx) / 2 },
    ...{ progress, color: fill === 'neutral' ? 'text' : fill },
  });
  return [
    ...label.items,
    ...(trackOpacity > 0
      ? [{ ...bar, width: rows.trackWidth, fill: 'neutral', opacity: trackOpacity } as const]
      : []),
    ...(width < 1 ? [] : [{ ...bar, width, fill }]),
    ...value,
  ].map((part) => fadeItem(part, state.dim));
}

/** Reveal texts too wide for the value column leave no room for the bars. */
function checkRevealTexts(data: ComparisonBarsData, ctx: FrameContext): void {
  (data.actions ?? []).forEach((action, i) => {
    if (action.do !== 'reveal' || action.text === undefined) return;
    if (estimateTextWidth(action.text, ctx.bodyPx) <= ctx.box.width * 0.4) return;
    ctx.report({
      severity: 'error',
      code: 'TEXT_TOO_LONG',
      path: `data.actions[${String(i)}].text`,
      message: `"${action.text}" is too wide to sit beside the bars`,
      hint: 'Shorten the revealed value to a few characters, e.g. "Free" or "2x".',
    });
  });
}

/**
 * The bars with `data.actions` (Decisions 2 and 3): items with a `reveal` show their label, an
 * empty track and "?" until their word, then grow and count up; focus, win, lose, title and pill
 * colour and dim them. The bar scale stays the data's largest value from the start.
 */
export function boardFrame(
  data: ComparisonBarsData,
  ctx: FrameContext,
  board: BoardState,
): DisplayItem[] {
  const chrome = boardChrome(ctx, { data, board }, naturalHeight(ctx, data.items.length));
  const bodyCtx = { ...ctx, box: chrome.rows };
  checkRevealTexts(data, bodyCtx);
  const { waitsFor, texts } = reveals(data);
  const rows = rowsLayout(data, bodyCtx, [UNKNOWN, ...texts]);
  const accent = accentIndex(data);
  const bars = data.items.flatMap((_, index) =>
    boardRow({ data, ctx: bodyCtx, rows, index, accent, board, waitsFor }),
  );
  return [...chrome.titleItems, ...bars, ...pillItems(ctx, board.pill, chrome.pillTop)];
}
