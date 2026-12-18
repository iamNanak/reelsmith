import { fadeItem, type DisplayItem } from '../../domain/display-list.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont, displayFont } from '../../domain/theme.js';
import type { BoardState } from '../../layout/step-effects.js';
import { textBlock, type TextBlock } from '../../layout/text-items.js';
import type { TitledArea } from '../../layout/title.js';
import type { BuildUpTableData } from './slots.schema.js';
import type { TableLayout } from './table-layout.js';

/** Index of the last action of kind `kind` that sets `text`, for issue paths. */
function actionPath(data: BuildUpTableData, kind: 'title' | 'pill', text: string): string {
  const index = (data.actions ?? []).findLastIndex((a) => a.do === kind && a.text === text);
  return `data.actions[${String(index)}].text`;
}

/**
 * The title that takes the most room as drawn (lines, then width), measured the way the title
 * draws it, so its room is reserved from the start and a later title never overlaps the table.
 */
export function reservedTitle(data: BuildUpTableData, ctx: FrameContext): string | undefined {
  const texts = [
    ...(data.title === undefined ? [] : [data.title]),
    ...(data.actions ?? []).flatMap((a) =>
      a.do === 'title' && a.text !== undefined ? [a.text] : [],
    ),
  ];
  const silent: FrameContext = { ...ctx, report: () => undefined };
  const room = (text: string): [number, number] => {
    const block = titleBlock(silent, { text, path: 'data.title', top: 0 });
    return [block.height, block.width];
  };
  let best: { text: string; size: [number, number] } | undefined;
  for (const text of texts) {
    const size = room(text);
    const bigger =
      best === undefined ||
      size[0] > best.size[0] ||
      (size[0] === best.size[0] && size[1] > best.size[1]);
    if (bigger) best = { text, size };
  }
  return best?.text;
}

/** What the title and pill read: the data and the board's state on this frame. */
export interface Board {
  readonly data: BuildUpTableData;
  readonly state: BoardState;
}

interface TitleLine {
  readonly text: string;
  readonly path: string;
  readonly top: number;
}

function titleBlock(ctx: FrameContext, line: TitleLine): TextBlock {
  return textBlock(ctx, {
    ...line,
    x: ctx.box.x,
    y: line.top,
    maxWidth: ctx.box.width,
    preferredPx: ctx.bodyPx * 1.25,
    font: displayFont(ctx.theme),
    maxLines: 2,
  });
}

function titleAt(ctx: FrameContext, line: TitleLine): DisplayItem[] {
  return titleBlock(ctx, line).items;
}

/** The title: the data's, cross-faded from the one before to the latest `title` action's text. */
export function titleItems(ctx: FrameContext, board: Board, titled: TitledArea): DisplayItem[] {
  const first = titled.items[0];
  if (first?.kind !== 'text') return [];
  const { data } = board;
  const top = first.y;
  const next = board.state.title;
  const ownText = next === undefined ? data.title : (next.prevText ?? data.title);
  const ownPath =
    next?.prevText === undefined ? 'data.title' : actionPath(data, 'title', ownText ?? '');
  const own = ownText === undefined ? [] : titleAt(ctx, { text: ownText, path: ownPath, top });
  if (next === undefined) return own;
  const path = actionPath(data, 'title', next.text);
  const replaced = titleAt(ctx, { text: next.text, path, top });
  return [
    ...own.map((item) => fadeItem(item, 1 - next.progress)),
    ...replaced.map((item) => fadeItem(item, next.progress)),
  ];
}

interface PillAt {
  readonly x: number;
  readonly y: number;
  readonly table: TableLayout;
}

/** One pill: a rounded `win` rect (the accent is kept for the cell being filled) and its text. */
function onePill(
  ctx: FrameContext,
  line: { text: string; path: string },
  at: PillAt,
): DisplayItem[] {
  const { table } = at;
  const centre = at.x + table.width / 2;
  const block = textBlock(ctx, {
    ...line,
    x: centre,
    y: at.y + (table.pillHeight - table.px) / 2,
    maxWidth: table.width - 2 * table.pad,
    preferredPx: table.px,
    font: bodyFont(ctx.theme),
    align: 'center',
    color: 'background',
  });
  const width = Math.min(table.width, block.width + 2 * table.pad);
  const rect: DisplayItem = {
    kind: 'rect',
    ...{ x: centre - width / 2, y: at.y, width, height: table.pillHeight },
    fill: 'win',
    radius: table.pillHeight / 2,
  };
  return [rect, ...block.items];
}

/**
 * The latest `pill` text centred under the rows: the first fades in, a later one cross-fades
 * from the one before.
 */
export function pillItems(ctx: FrameContext, board: Board, at: PillAt): DisplayItem[] {
  const { pill } = board.state;
  if (pill === undefined || at.table.pillHeight <= 0) return [];
  const path = actionPath(board.data, 'pill', pill.text);
  const fresh = onePill(ctx, { text: pill.text, path }, at).map((i) => fadeItem(i, pill.progress));
  const { prevText } = pill;
  if (prevText === undefined || prevText === pill.text || pill.progress >= 1) return fresh;
  const oldPath = actionPath(board.data, 'pill', prevText);
  const old = onePill(ctx, { text: prevText, path: oldPath }, at);
  return [...old.map((i) => fadeItem(i, 1 - pill.progress)), ...fresh];
}
