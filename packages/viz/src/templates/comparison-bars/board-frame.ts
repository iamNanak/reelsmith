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
import { labelShift, rowPicture } from './bars-picture.js';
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
  /** Labels whose first reveal carries `text`: that text replaces "?" directly, no count-up. */
  readonly firstHasText: ReadonlySet<string>;
}

type Reveals = Pick<BoardRow, 'waitsFor' | 'firstHasText'> & { readonly texts: string[] };

/** The reveal texts aimed at each label, and the labels that wait for a reveal. */
function reveals(data: ComparisonBarsData): Reveals {
  const labels = new Set(data.items.map((item) => item.label));
  const aimed = (data.actions ?? []).filter(
    (action) => action.do === 'reveal' && action.target !== undefined && labels.has(action.target),
  );
  const first = new Map<string, boolean>();
  for (const action of aimed) {
    const target = action.target ?? '';
    if (!first.has(target)) first.set(target, action.text !== undefined);
  }
  return {
    waitsFor: new Set(first.keys()),
    firstHasText: new Set([...first].flatMap(([target, text]) => (text ? [target] : []))),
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
  const { x, y } = at;
  const text = (shown: string, color: ThemeToken): DisplayText => {
    const align = 'left';
    return { kind: 'text', text: shown, x, y, font, align, color };
  };
  if (state.waiting) return [text(UNKNOWN, 'text')];
  const number = text(formatLike(item.value * at.progress, item.value, data.unit), at.color);
  const own = row.waitsFor.has(item.label);
  if (state.text === undefined) return own ? popped(number, state.shown, ctx) : [number];
  const textIn = state.textIn ?? 1;
  const fresh = row.firstHasText.has(item.label) ? text(UNKNOWN, 'text') : number;
  const was = state.prevText === undefined ? fresh : text(state.prevText, at.color);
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

function labelItems(row: BoardRow, text: string): DisplayItem[] {
  const { ctx, rows, index } = row;
  const font = bodyFont(ctx.theme);
  const path = `data.items[${String(index)}].label`;
  const shift = labelShift(row.data.items[index], rows);
  const x = ctx.box.x + shift;
  const maxWidth = ctx.box.width - shift;
  const y = rows.band(index);
  return textBlock(ctx, { text, path, x, y, maxWidth, preferredPx: rows.textPx, font }).items;
}

interface BarAt {
  readonly y: number;
  readonly width: number;
  readonly fill: ThemeToken;
  /** Opacity of the empty track behind the bar; 0 draws none. */
  readonly track: number;
}

/** The faint empty track (while a reveal waits) and the bar itself. */
function barItems(row: BoardRow, at: BarAt): DisplayItem[] {
  const { rows, ctx } = row;
  const { x } = ctx.box;
  const { y, width, fill, track } = at;
  const height = rows.thickness;
  const radius = height * 0.2;
  const parts: DisplayItem[] = [];
  if (track > 0) {
    const trackWidth = rows.trackWidth;
    parts.push({
      kind: 'rect',
      x,
      y,
      width: trackWidth,
      height,
      radius,
      fill: 'neutral',
      opacity: track,
    });
  }
  if (width >= 1) parts.push({ kind: 'rect', x, y, width, height, radius, fill });
  return parts;
}

function boardRow(row: BoardRow): DisplayItem[] {
  const { data, ctx, rows, index } = row;
  const item = data.items[index];
  if (item === undefined) return [];
  const state = row.board.target(item.label);
  const progress = growOf(row, state, item.label);
  const y = rows.band(index) + lineHeight(rows.textPx);
  const width = rows.barX(item.value * progress);
  const fill = fillOf(state, index === row.accent);
  const track = row.waitsFor.has(item.label) ? TRACK_OPACITY * (1 - state.shown) : 0;
  const valueX = ctx.box.x + width + rows.textPx * 0.3;
  const valueY = y + (rows.thickness - rows.textPx) / 2;
  const color = fill === 'neutral' ? 'text' : fill;
  const picture = rowPicture({
    item,
    rows,
    body: ctx.box,
    index,
    opacity: Math.min(1, Math.max(0, progress)),
  });
  return [
    ...picture,
    ...labelItems(row, item.label),
    ...barItems(row, { y, width, fill, track }),
    ...valueItems(row, state, { x: valueX, y: valueY, progress, color }),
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
  const { waitsFor, firstHasText, texts } = reveals(data);
  const rows = rowsLayout(data, bodyCtx, [UNKNOWN, ...texts]);
  const accent = accentIndex(data);
  const bars = data.items.flatMap((_, index) =>
    boardRow({ data, ctx: bodyCtx, rows, index, accent, board, waitsFor, firstHasText }),
  );
  return [...chrome.titleItems, ...bars, ...pillItems(ctx, board.pill, chrome.pillTop)];
}
