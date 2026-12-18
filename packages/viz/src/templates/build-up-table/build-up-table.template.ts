import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { reportTooDense } from '../../layout/reveal.js';
import { boardState, revealTexts, type BoardState } from '../../layout/step-effects.js';
import { textBlock } from '../../layout/text-items.js';
import { withTitle } from '../../layout/title.js';
import { BuildUpTableSlots, type BuildUpTableData } from './slots.schema.js';
import { cellItems, revealTimes, type RevealTimes } from './table-cells.js';
import { pillItems, reservedTitle, titleItems } from './table-chrome.js';
import { cellId, colLeft, fitTable, rowTop, type TableLayout } from './table-layout.js';

/** Rows a lower plate holds; more covers too much of the speaker. */
const LOWER_PLATE_ROWS = 2;

interface Placed {
  readonly data: BuildUpTableData;
  readonly table: TableLayout;
  readonly x: number;
  readonly y: number;
}

/** Column headers, centred over the value columns, in the neutral colour. */
function headerItems(ctx: FrameContext, p: Placed): DisplayItem[] {
  const { table } = p;
  return p.data.columns.flatMap((text, col) => {
    const left = p.x + colLeft(table, col);
    return textBlock(ctx, {
      text,
      path: `data.columns[${String(col)}]`,
      ...{ x: left + table.colWidth / 2, y: p.y, maxWidth: table.colWidth },
      preferredPx: table.px,
      font: bodyFont(ctx.theme),
      align: 'center',
      color: 'neutral',
    }).items;
  });
}

interface RowContext {
  readonly placed: Placed;
  readonly board: BoardState;
  readonly reveals: RevealTimes;
}

function labelItems(ctx: FrameContext, placed: Placed, row: number): DisplayItem[] {
  const { data, table, x } = placed;
  const top = placed.y + rowTop(table, row);
  return textBlock(ctx, {
    text: data.rows[row]?.label ?? '',
    path: `data.rows[${String(row)}].label`,
    x,
    // Stacked: on its own line over the cells; else centred on the cells in its column.
    y: table.stacked ? top : top + (table.rowHeight - table.px) / 2,
    maxWidth: table.stacked ? table.width : table.cellsX,
    preferredPx: table.px,
    font: bodyFont(ctx.theme),
  }).items;
}

function rowItems(ctx: FrameContext, rc: RowContext, row: number): DisplayItem[] {
  const { data, table, x } = rc.placed;
  const top = rc.placed.y + rowTop(table, row) + table.labelHeight;
  const cells = (data.rows[row]?.cells ?? []).flatMap((value, col) => {
    const id = cellId(row, col);
    const filling = rc.reveals.newest?.id === id ? rc.reveals.newest.startMs : undefined;
    const poppedAt = rc.reveals.popAt.get(id);
    return cellItems(ctx, {
      box: { x: x + colLeft(table, col), y: top, width: table.colWidth, height: table.rowHeight },
      ...{ table, value, path: `data.rows[${String(row)}].cells[${String(col)}]` },
      hasText: value !== '' || revealTexts(data.actions, id).length > 0,
      state: rc.board.target(id),
      ...(poppedAt === undefined ? {} : { poppedAt }),
      ...(filling === undefined ? {} : { fillingAt: filling }),
    });
  });
  return [...labelItems(ctx, rc.placed, row), ...cells];
}

/** Every `pill` text is measured now, so a too-long one is reported before any word fires. */
function checkPills(ctx: FrameContext, data: BuildUpTableData, table: TableLayout): void {
  (data.actions ?? []).forEach((a, index) => {
    if (a.do !== 'pill' || a.text === undefined) return;
    const path = `data.actions[${String(index)}].text`;
    const font = bodyFont(ctx.theme);
    textBlock(ctx, {
      text: a.text,
      path,
      x: 0,
      y: 0,
      maxWidth: table.width - 2 * table.pad,
      preferredPx: table.px,
      font,
    });
  });
}

function checkDensity(ctx: FrameContext, data: BuildUpTableData, fits: boolean): void {
  const rows = data.rows.length;
  if ((ctx.layout === 'lower-plate' || ctx.layout === 'top-card') && rows > LOWER_PLATE_ROWS) {
    reportTooDense(
      ctx,
      'data.rows',
      `${String(rows)} rows (a lower plate holds ${String(LOWER_PLATE_ROWS)})`,
    );
  } else if (!fits) {
    reportTooDense(
      ctx,
      'data.rows',
      `${String(rows)} rows of ${String(data.columns.length)} columns`,
    );
  }
}

function frame(data: BuildUpTableData, ctx: FrameContext): DisplayItem[] {
  const board = boardState(data.actions, ctx);
  const title = reservedTitle(data, ctx);
  const table = fitTable(data, ctx, withTitle(ctx, title).body.height);
  const titled = withTitle(ctx, title, table.height);
  checkDensity(ctx, data, table.natural <= ctx.box.width && table.height <= titled.body.height);
  checkPills(ctx, data, table);
  const x = ctx.box.x + (ctx.box.width - table.width) / 2;
  const placed: Placed = { data, table, x, y: titled.body.y };
  const rc: RowContext = { placed, board, reveals: revealTimes(data.actions, ctx.motion) };
  const pillY = titled.body.y + table.height - table.pillHeight;
  return [
    ...(board.has ? titleItems(ctx, { data, state: board }, titled) : titled.items),
    ...headerItems(ctx, placed),
    ...data.rows.flatMap((_, row) => rowItems(ctx, rc, row)),
    ...pillItems(ctx, { data, state: board }, { x, y: pillY, table }),
  ];
}

export const buildUpTableTemplate = defineTemplate({
  id: 'build-up-table',
  summary:
    'A comparison table: row labels down the left, 2–3 value columns. Only a cell with its own `reveal` action waits as "?" and fills in (accent outline and a pop) on its word; every other cell shows at once. Lower plate: at most 2 rows. Targets are cells "<row>.<col>", 1-based ("2.1"). Data: title?, columns[2–3] (≤ 14), rows[2–5]{label (≤ 16), cells[one per column] (≤ 10, "" for empty)}, actions? [{atWord, do: reveal|focus|win|lose|pill|title, target (reveal/focus/win/lose): "row.col" e.g. "2.1", text?}]',
  layouts: ['full-screen', 'behind-speaker', 'lower-plate', 'top-card', 'split', 'face-circle'],
  slots: BuildUpTableSlots,
  example: {
    title: '₹1 crore buys…',
    columns: ['Delhi', 'Pune'],
    rows: [
      { label: 'Flat', cells: ['1BHK', '3BHK'] },
      { label: 'Gym', cells: ['No', 'Yes'] },
    ],
  },
  actionTargets: (data) => data.rows.flatMap((row, r) => row.cells.map((_, c) => cellId(r, c))),
  frame,
});
