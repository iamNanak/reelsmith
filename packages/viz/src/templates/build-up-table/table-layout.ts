import type { FrameContext } from '../../domain/template.js';
import { estimateTextWidth, lineHeight } from '../../domain/text-fit.js';
import { largestFit } from '../../layout/fit-size.js';
import { revealTexts } from '../../layout/step-effects.js';
import type { BuildUpTableData } from './slots.schema.js';

/** What a cell waiting for its `reveal` shows. */
export const WAITING_TEXT = '?';

/** The action target of data cell (row, col), both 0-based here: "1.1" is the first. */
export function cellId(row: number, col: number): string {
  return `${String(row + 1)}.${String(col + 1)}`;
}

/** Every text cell (row, col) can show: its value, "?" and each reveal text aimed at it. */
export function cellTexts(data: BuildUpTableData, row: number, col: number): string[] {
  const revealed = revealTexts(data.actions, cellId(row, col));
  return [data.rows[row]?.cells[col] ?? '', WAITING_TEXT, ...revealed];
}

/** Sizes of the table at one text size, from its top-left corner. */
export interface TableLayout {
  readonly px: number;
  /** Row labels on their own line above each row's cells (tall frames, long labels). */
  readonly stacked: boolean;
  /** Space inside a cell, left and right of its text. */
  readonly pad: number;
  /** Space between columns and between rows. */
  readonly gap: number;
  /** Where the first value column starts: after the label column, or 0 when stacked. */
  readonly cellsX: number;
  readonly colWidth: number;
  readonly width: number;
  readonly headerHeight: number;
  /** The label's own line over the cells when stacked; 0 otherwise. */
  readonly labelHeight: number;
  /** One cell's height. */
  readonly rowHeight: number;
  /** Room for the pill under the rows; 0 when the data has no `pill` action. */
  readonly pillHeight: number;
  /** Everything: header, rows and pill room. */
  readonly height: number;
  /** Width the table needs at this size; over the box width means it does not fit. */
  readonly natural: number;
}

/** Top of row `row`'s block (its label line when stacked, else its cells), from the table top. */
export function rowTop(table: TableLayout, row: number): number {
  return table.headerHeight + table.gap + row * (table.labelHeight + table.rowHeight + table.gap);
}

/** Left of value column `col`, from the table's left. */
export function colLeft(table: TableLayout, col: number): number {
  return table.cellsX + col * (table.colWidth + table.gap);
}

function widest(texts: readonly string[], px: number): number {
  return Math.max(0, ...texts.map((text) => estimateTextWidth(text, px)));
}

function allCellTexts(data: BuildUpTableData): string[] {
  return data.rows.flatMap((row, r) => row.cells.flatMap((_, c) => cellTexts(data, r, c)));
}

export function hasPill(data: BuildUpTableData): boolean {
  return (data.actions ?? []).some((a) => a.do === 'pill' && a.text !== undefined);
}

interface Widths {
  readonly cellsX: number;
  readonly colWidth: number;
  readonly width: number;
  readonly natural: number;
}

/** One try of the fit: a text size and whether the labels stack. */
interface Try {
  readonly px: number;
  readonly stacked: boolean;
}

function widths(data: BuildUpTableData, ctx: FrameContext, { px, stacked }: Try): Widths {
  const pad = Math.round(px * 0.35);
  const gap = Math.round(ctx.minTextPx * 0.2);
  const columns = data.columns.length;
  const labels = widest(
    data.rows.map((row) => row.label),
    px,
  );
  const colNatural = Math.max(
    widest(data.columns, px),
    widest(allCellTexts(data), px) + 2 * pad,
    px * 2,
  );
  const cells = columns * colNatural + (columns - 1) * gap;
  const cellsX = stacked ? 0 : labels + pad;
  const natural = stacked ? Math.max(labels, cells) : cellsX + cells;
  // Wide frames keep the table near its natural width instead of stretching thin cells.
  const width = Math.min(ctx.box.width, natural * 1.3);
  const colWidth = (width - cellsX - (columns - 1) * gap) / columns;
  return { cellsX, colWidth, width, natural };
}

function measure(data: BuildUpTableData, ctx: FrameContext, at: Try): TableLayout {
  const { px, stacked } = at;
  const line = lineHeight(px);
  const gap = Math.round(ctx.minTextPx * 0.2);
  // A lower plate keeps cells snug so two rows and a title fit over the speaker.
  const inset =
    2 * Math.round(px * (ctx.layout === 'lower-plate' || ctx.layout === 'top-card' ? 0.12 : 0.25));
  const labelHeight = stacked ? line : 0;
  const rowHeight = line + inset;
  const pillHeight = hasPill(data) ? line + inset : 0;
  const rows = data.rows.length * (labelHeight + rowHeight + gap);
  const height = line + rows + (pillHeight > 0 ? gap + pillHeight : 0);
  const pad = Math.round(px * 0.35);
  const common = { px, stacked, pad, gap, headerHeight: line, labelHeight, rowHeight };
  return { ...common, ...widths(data, ctx, at), pillHeight, height };
}

/** Where sizes start: a little over the label size on a cover (under the title's), else the label size. */
function startPx(ctx: FrameContext): number {
  return ctx.layout === 'full-screen' ? Math.round(ctx.bodyPx * 1.2) : ctx.bodyPx;
}

function fitsIn(ctx: FrameContext, room: number): (t: TableLayout) => boolean {
  return (t) => t.natural <= ctx.box.width && t.height <= room;
}

/**
 * The table at the largest text size that fits `room`: a grid with the labels in their own
 * column, else (narrow frames, long labels) each label on a line above its cells. Neither
 * fitting gives the grid at the minimum size, which the caller reports.
 */
export function fitTable(data: BuildUpTableData, ctx: FrameContext, room: number): TableLayout {
  const fits = fitsIn(ctx, room);
  const at = (stacked: boolean): TableLayout =>
    largestFit({
      fromPx: startPx(ctx),
      minPx: ctx.minTextPx,
      build: (px) => measure(data, ctx, { px, stacked }),
      fits,
    });
  const grid = at(false);
  if (fits(grid)) return grid;
  const stacked = at(true);
  return fits(stacked) ? stacked : grid;
}
