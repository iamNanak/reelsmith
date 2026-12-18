import { fadeItem, type DisplayItem, type DisplayText } from '../../domain/display-list.js';
import { applyEntrance } from '../../domain/entrances.js';
import { easedProgress, type Motion } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import { stepStartMs } from '../../domain/steps.js';
import type { VisualAction } from '../../domain/steps-slot.js';
import type { FrameContext } from '../../domain/template.js';
import { displayFont } from '../../domain/theme.js';
import type { TargetState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { roundedRectPath } from './rounded-rect.js';
import { WAITING_TEXT, type TableLayout } from './table-layout.js';

/**
 * When reveals fired: each cell's latest pop (its first reveal, or a later one with new text),
 * and the newest of all (the cell being filled).
 */
export interface RevealTimes {
  readonly popAt: ReadonlyMap<string, number>;
  readonly newest?: { readonly id: string; readonly startMs: number };
}

/** The reveals reached by now, with when each fired, in listed order. */
function reached(
  actions: readonly VisualAction[],
  motion: Motion,
): { id: string; startMs: number; swaps: boolean }[] {
  return actions.flatMap((step) => {
    if (step.do !== 'reveal' || step.target === undefined) return [];
    const startMs = stepStartMs(step, motion.spoken, motion.beatsMs);
    if (startMs === undefined || motion.localMs < startMs) return [];
    return [{ id: step.target, startMs, swaps: step.text !== undefined }];
  });
}

export function revealTimes(
  actions: readonly VisualAction[] | undefined,
  motion: Motion,
): RevealTimes {
  const popAt = new Map<string, number>();
  let newest: RevealTimes['newest'];
  for (const { id, startMs, swaps } of reached(actions ?? [], motion)) {
    if (swaps || !popAt.has(id)) popAt.set(id, startMs);
    if (newest === undefined || startMs >= newest.startMs) newest = { id, startMs };
  }
  return newest === undefined ? { popAt } : { popAt, newest };
}

/** The cell being filled: its outline is in for one item entrance, then fades over another. */
function outlineOpacity(motion: Motion, startMs: number): number {
  const inMs = motion.timing.itemInMs;
  const on = easedProgress(motion.localMs, startMs, startMs + inMs);
  return on * (1 - easedProgress(motion.localMs, startMs + inMs, startMs + 2 * inMs));
}

export interface CellInput {
  readonly box: Box;
  readonly table: TableLayout;
  /** The data's value ("" for an empty cell). */
  readonly value: string;
  /** Will the cell ever show text: a value, or a reveal with text aimed at it. */
  readonly hasText: boolean;
  readonly path: string;
  readonly state: TargetState;
  /** When this cell last popped (its first reveal, or a later one with text), if it has. */
  readonly poppedAt?: number;
  /** When this cell is the one being filled: its newest reveal's start. */
  readonly fillingAt?: number;
}

function centred(ctx: FrameContext, cell: CellInput, text: string): DisplayText[] {
  const { box, table } = cell;
  const block = textBlock(ctx, {
    text,
    path: cell.path,
    x: box.x + box.width / 2,
    y: box.y + (box.height - table.px) / 2,
    maxWidth: box.width - 2 * table.pad,
    preferredPx: table.px,
    font: displayFont(ctx.theme),
    align: 'center',
  });
  return block.items;
}

function popped(ctx: FrameContext, cell: CellInput, items: DisplayItem[]): DisplayItem[] {
  if (cell.poppedAt === undefined) return items;
  return applyEntrance({
    items,
    name: 'pop',
    localMs: ctx.motion.localMs - cell.poppedAt,
    durationMs: ctx.motion.durationMs,
    box: cell.box,
  });
}

/** A `reveal` with new text after the first: the text before it fades out as the new one fades in. */
function swapIn(ctx: FrameContext, cell: CellInput, items: DisplayItem[]): DisplayItem[] {
  const { state } = cell;
  const textIn = state.textIn ?? 1;
  if (state.text === undefined || state.shown < 1 || textIn >= 1) return items;
  const before = state.prevText ?? cell.value;
  const old = before === '' ? [] : centred(ctx, cell, before);
  return [...old.map((i) => fadeItem(i, 1 - textIn)), ...items.map((i) => fadeItem(i, textIn))];
}

/** The value as it lands: popped (peak ≤ 1.12) since its latest pop, faded in by `shown`. */
function valueItems(ctx: FrameContext, cell: CellInput): DisplayItem[] {
  const { state } = cell;
  const text = state.text ?? cell.value;
  if (text === '') return [];
  // On the win fill the text turns `background` only once the tint is mostly in, so it stays readable.
  const winning = state.tone?.token === 'win' && state.tone.progress >= 0.5;
  const color = winning ? 'background' : 'text';
  const items = centred(ctx, cell, text).map((item) => ({ ...item, color }) as const);
  return swapIn(ctx, cell, popped(ctx, cell, items)).map((i) => fadeItem(i, state.shown));
}

function waitingItems(ctx: FrameContext, cell: CellInput): DisplayItem[] {
  // An empty cell waiting for a reveal that brings text shows "?" too; one that never gets text stays empty.
  if (!cell.hasText) return [];
  const fade = 1 - cell.state.shown;
  if (fade <= 0) return [];
  return centred(ctx, cell, WAITING_TEXT).map((item) =>
    fadeItem({ ...item, color: 'neutral' }, fade),
  );
}

function boxItems(ctx: FrameContext, cell: CellInput): DisplayItem[] {
  const radius = Math.round(ctx.minTextPx * 0.3);
  const base: DisplayItem = { kind: 'rect', ...cell.box, fill: 'neutral', radius, opacity: 0.2 };
  const { tone } = cell.state;
  if (tone === undefined || tone.progress <= 0) return [base];
  const strength = tone.token === 'win' ? 1 : 0.6;
  const tint: DisplayItem = {
    kind: 'rect',
    ...cell.box,
    fill: tone.token,
    radius,
    opacity: tone.progress * strength,
  };
  return [base, tint];
}

function outlineItems(ctx: FrameContext, cell: CellInput): DisplayItem[] {
  if (cell.fillingAt === undefined) return [];
  const opacity = outlineOpacity(ctx.motion, cell.fillingAt);
  if (opacity <= 0) return [];
  const widthPx = Math.max(2, Math.round(ctx.minTextPx * 0.12));
  const d = roundedRectPath(cell.box, Math.round(ctx.minTextPx * 0.3));
  return [{ kind: 'path', d, stroke: { color: 'accent', widthPx }, opacity }];
}

/** One data cell: its box, a win/lose tint, "?" or the value, and the filling outline; dimmed. */
export function cellItems(ctx: FrameContext, cell: CellInput): DisplayItem[] {
  const items = [
    ...boxItems(ctx, cell),
    ...(cell.state.waiting ? [] : valueItems(ctx, cell)),
    ...waitingItems(ctx, cell),
    ...outlineItems(ctx, cell),
  ];
  return items.map((item) => fadeItem(item, cell.state.dim));
}
